// npm run gen이 쓰는 생성기. ENDPOINTS 표와 zod 스키마에서 OpenAPI 문서와 타입 파일을 만든다.
// 같은 계약이면 같은 바이트가 나와야 한다: 키 순서는 ENDPOINTS와 zod가 정하고, 시각이나 환경 값은 넣지 않는다.
import { z } from "zod";
import { ApiErrorResponseSchema } from "./common.ts";
import { type Access, ENDPOINTS, type Endpoint } from "./endpoints.ts";
import { ReviewPhotoFileSchema } from "./reviews.ts";

export const GENERATED_MARKER = "생성물, 직접 고치지 않음";
const SOURCE_NOTE = "packages/contracts/src의 zod 스키마에서 npm run gen이 만든다";

/** 생성물이 놓이는 곳(저장소 뿌리 기준). */
export const GENERATED_FILES = {
  openapi: "packages/contracts/generated/openapi.json",
  types: "packages/contracts/generated/api-types.ts",
} as const;

/** JSON으로 나타낼 수 없는 본문(파일). 여기 없는 custom 스키마가 계약에 나오면 생성이 멈춘다. */
const BINARY_BODIES = new Map<z.ZodType, string>([[ReviewPhotoFileSchema, "image/*"]]);

const ACCESS_TEXT: Record<Access, string> = {
  public: "누구나",
  user: "로그인한 누구나",
  customer: "고객만",
  staff: "상담원 · 관리자",
  admin: "관리자만",
  dev: "개발 모드에서만(로그인 없음, 아니면 404)",
};

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = { [key: string]: Json };
type Part = "params" | "query" | "body" | "response";

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** zod 스키마 하나를 JSON Schema로. 요청 쪽은 들어오는 모양(input), 응답은 나가는 모양(output)이다. */
function jsonSchemaOf(schema: z.ZodType, part: Part, where: string): JsonObject {
  if (BINARY_BODIES.has(schema)) return { type: "string", format: "binary" };
  let converted: unknown;
  try {
    converted = z.toJSONSchema(schema, { io: part === "response" ? "output" : "input", unrepresentable: "throw" });
  } catch (error) {
    throw new Error(`${where}의 스키마를 JSON Schema로 바꾸지 못했습니다`, { cause: error });
  }
  const json = converted as JsonObject;
  delete json.$schema;
  dropDateTimePatterns(json);
  return json;
}

/** zod는 시각 문자열마다 format: date-time과 함께 같은 긴 정규식을 싣는다. format이 같은 뜻이라 정규식은 뺀다. */
function dropDateTimePatterns(json: Json): void {
  if (Array.isArray(json)) {
    for (const item of json) dropDateTimePatterns(item);
    return;
  }
  if (!isObject(json)) return;
  if (json.format === "date-time") delete json.pattern;
  for (const value of Object.values(json)) dropDateTimePatterns(value);
}

function openApiPath(path: string): string {
  return path.replace(/:([A-Za-z]+)/g, "{$1}");
}

function propertiesOf(json: JsonObject, where: string): [string, JsonObject, boolean][] {
  const properties = json.properties;
  if (json.type !== "object" || !isObject(properties)) throw new Error(`${where}는 객체 스키마여야 합니다`);
  const required = Array.isArray(json.required) ? json.required : [];
  return Object.entries(properties).map(([name, value]) => {
    if (!isObject(value)) throw new Error(`${where}.${name}의 스키마가 객체가 아닙니다`);
    return [name, value, required.includes(name)];
  });
}

function contentOf(schema: z.ZodType, part: Part, where: string): JsonObject {
  const media = BINARY_BODIES.get(schema) ?? "application/json";
  return { [media]: { schema: jsonSchemaOf(schema, part, where) } };
}

/** 성공 상태별 응답. 상태는 ENDPOINTS의 created가 정하고, 컨트롤러가 같은 규칙으로 보낸다. */
function successResponses(name: string, endpoint: Endpoint): JsonObject {
  const { response, created } = endpoint;
  if (response === null) {
    if (created !== undefined) throw new Error(`${name}은 본문 없는 응답인데 created가 있습니다`);
    return { "204": { description: "본문 없음" } };
  }
  const content = contentOf(response, "response", `${name}.response`);
  if (created === undefined) return { "200": { description: "성공", content } };
  const responses: JsonObject = { "201": { description: "새로 만듦", content } };
  if (created === "first") responses["200"] = { description: "같은 요청을 다시 보내 이미 만든 것을 돌려줌", content };
  return responses;
}

function operationOf(name: string, endpoint: Endpoint): JsonObject {
  const parameters: Json[] = [];
  if (endpoint.params) {
    for (const [param, schema] of propertiesOf(jsonSchemaOf(endpoint.params, "params", `${name}.params`), `${name}.params`)) {
      parameters.push({ name: param, in: "path", required: true, schema });
    }
  }
  if (endpoint.query) {
    for (const [param, schema, required] of propertiesOf(jsonSchemaOf(endpoint.query, "query", `${name}.query`), `${name}.query`)) {
      parameters.push({ name: param, in: "query", required, schema });
    }
  }
  const success = successResponses(name, endpoint);
  const operation: JsonObject = {
    operationId: name,
    "x-access": endpoint.access,
    description: `권한: ${ACCESS_TEXT[endpoint.access]}`,
  };
  if (parameters.length > 0) operation.parameters = parameters;
  if (endpoint.body) operation.requestBody = { required: true, content: contentOf(endpoint.body, "body", `${name}.body`) };
  operation.responses = { ...success, default: { description: "실패. code로 이유를 가린다", content: { "application/json": { schema: { $ref: "#/components/schemas/ApiErrorResponse" } } } } };
  return operation;
}

export function buildOpenApi(): JsonObject {
  const paths: JsonObject = {};
  for (const [name, endpoint] of Object.entries(ENDPOINTS) as [string, Endpoint][]) {
    const key = openApiPath(endpoint.path);
    const item = paths[key] ?? {};
    if (!isObject(item)) throw new Error(`${key} 경로 항목이 객체가 아닙니다`);
    const method = endpoint.method.toLowerCase();
    if (method in item) throw new Error(`${endpoint.method} ${endpoint.path}가 ENDPOINTS에 두 번 나옵니다`);
    item[method] = operationOf(name, endpoint);
    paths[key] = item;
  }
  return {
    "x-generated": `${GENERATED_MARKER}. ${SOURCE_NOTE}.`,
    openapi: "3.1.0",
    info: {
      title: "그랩마켓 API",
      version: "1.0.0",
      description: "로그인은 POST /api/auth/login이 내려 주는 세션 쿠키로 한다. 각 API의 x-access가 누가 부를 수 있는지다.",
    },
    paths,
    components: { schemas: { ApiErrorResponse: jsonSchemaOf(ApiErrorResponseSchema, "response", "ApiErrorResponse") } },
  };
}

// ---------- 타입 파일 ----------

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function indent(text: string, depth: number): string {
  return "  ".repeat(depth) + text;
}

function union(parts: string[]): string {
  const unique = [...new Set(parts)];
  return unique.join(" | ");
}

function literal(value: Json): string {
  if (value === null || typeof value === "boolean" || typeof value === "number" || typeof value === "string") return JSON.stringify(value);
  throw new Error(`리터럴로 쓸 수 없는 값입니다: ${JSON.stringify(value)}`);
}

/** JSON Schema 하나를 TypeScript 타입 식으로. 계약에 나오는 모양만 다루고, 모르는 모양이면 멈춘다. */
function typeOf(json: JsonObject, depth: number, where: string): string {
  if ("const" in json) return literal(json.const ?? null);
  if (Array.isArray(json.enum)) return union(json.enum.map(literal));
  const alternatives = json.anyOf ?? json.oneOf;
  if (Array.isArray(alternatives)) {
    return union(
      alternatives.map((alternative, index) => {
        if (!isObject(alternative)) throw new Error(`${where}의 ${String(index)}번째 갈래가 객체가 아닙니다`);
        return typeOf(alternative, depth, where);
      }),
    );
  }
  const type = json.type;
  if (Array.isArray(type)) return union(type.map((single) => typeOf({ ...json, type: single }, depth, where)));
  switch (type) {
    case "string":
      return json.format === "binary" ? "Blob" : "string";
    case "integer":
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "null":
      return "null";
    case "array":
      return arrayType(json, depth, where);
    case "object":
      return objectType(json, depth, where);
    default:
      throw new Error(`${where}의 스키마 모양을 타입으로 바꿀 수 없습니다: ${JSON.stringify(json).slice(0, 200)}`);
  }
}

/** 괄호 · 중괄호 · 대괄호 밖에 | 가 있으면 배열로 감쌀 때 괄호가 필요하다. 문자열 리터럴 안의 글자는 건너뛴다. */
function hasTopLevelUnion(type: string): boolean {
  let depth = 0;
  let quoted = false;
  for (let index = 0; index < type.length; index += 1) {
    const char = type.charAt(index);
    if (quoted) {
      if (char === "\\") index += 1;
      else if (char === '"') quoted = false;
    } else if (char === '"') quoted = true;
    else if ("({[".includes(char)) depth += 1;
    else if (")}]".includes(char)) depth -= 1;
    else if (char === "|" && depth === 0) return true;
  }
  return false;
}

function arrayType(json: JsonObject, depth: number, where: string): string {
  if (Array.isArray(json.prefixItems)) {
    const items = json.prefixItems.map((item, index) => {
      if (!isObject(item)) throw new Error(`${where}의 ${String(index)}번째 자리가 객체가 아닙니다`);
      return typeOf(item, depth, where);
    });
    return `[${items.join(", ")}]`;
  }
  if (!isObject(json.items)) throw new Error(`${where} 배열에 items가 없습니다`);
  const item = typeOf(json.items, depth, `${where}[]`);
  return hasTopLevelUnion(item) ? `(${item})[]` : `${item}[]`;
}

function objectType(json: JsonObject, depth: number, where: string): string {
  const properties = isObject(json.properties) ? json.properties : {};
  const required = Array.isArray(json.required) ? json.required : [];
  const lines: string[] = [];
  for (const [name, value] of Object.entries(properties)) {
    if (!isObject(value)) throw new Error(`${where}.${name}의 스키마가 객체가 아닙니다`);
    const key = IDENTIFIER.test(name) ? name : JSON.stringify(name);
    const optional = required.includes(name) ? "" : "?";
    lines.push(indent(`${key}${optional}: ${typeOf(value, depth + 1, `${where}.${name}`)};`, depth + 1));
  }
  const extra = json.additionalProperties;
  if (isObject(extra)) lines.push(indent(`[key: string]: ${typeOf(extra, depth + 1, `${where}[key]`)};`, depth + 1));
  if (lines.length === 0) return extra === false ? "Record<string, never>" : "Record<string, unknown>";
  return `{\n${lines.join("\n")}\n${indent("}", depth)}`;
}

function pascal(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

const PART_SUFFIX: Record<Part, string> = { params: "Params", query: "Query", body: "Body", response: "Response" };

export function buildTypes(): string {
  const out: string[] = [
    `// ${GENERATED_MARKER}. ${SOURCE_NOTE}.`,
    "// 요청 쪽(Params · Query · Body)은 서버가 받는 모양, Response는 서버가 보내는 모양이다.",
    "",
  ];
  const table: string[] = [];
  for (const [name, endpoint] of Object.entries(ENDPOINTS) as [string, Endpoint][]) {
    const fields: string[] = [`method: ${JSON.stringify(endpoint.method)};`, `path: ${JSON.stringify(endpoint.path)};`, `access: ${JSON.stringify(endpoint.access)};`];
    if (endpoint.created !== undefined) fields.push(`created: ${JSON.stringify(endpoint.created)};`);
    for (const part of ["params", "query", "body", "response"] as const) {
      const schema = endpoint[part];
      if (schema === undefined) {
        fields.push(`${part}: never;`);
        continue;
      }
      if (schema === null) {
        fields.push(`${part}: null;`);
        continue;
      }
      const typeName = `${pascal(name)}${PART_SUFFIX[part]}`;
      out.push(`export type ${typeName} = ${typeOf(jsonSchemaOf(schema, part, `${name}.${part}`), 0, `${name}.${part}`)};`, "");
      fields.push(`${part}: ${typeName};`);
    }
    table.push(indent(`${name}: {`, 1), ...fields.map((field) => indent(field, 2)), indent("};", 1));
  }
  out.push(`export type ApiErrorResponse = ${typeOf(jsonSchemaOf(ApiErrorResponseSchema, "response", "ApiErrorResponse"), 0, "ApiErrorResponse")};`, "");
  out.push("/** ENDPOINTS 표와 같은 순서. 없는 부분은 never, 본문 없는 응답은 null이다. */", "export interface ApiEndpoints {", ...table, "}", "");
  return out.join("\n");
}

/** 저장소 뿌리 기준 경로 → 파일 내용. */
export function renderGenerated(): Record<string, string> {
  return {
    [GENERATED_FILES.openapi]: `${JSON.stringify(buildOpenApi(), null, 2)}\n`,
    [GENERATED_FILES.types]: buildTypes(),
  };
}
