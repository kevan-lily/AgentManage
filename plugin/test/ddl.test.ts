import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodeOs from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { createHandlers } from "../src/handlers.ts"
import { Amui } from "../src/rpc.ts"
import {
  COMMAND_MAX_LENGTH,
  MAX_ENTRIES,
  type DdlEntry,
  appendDdlEntry,
  defaultDdlPath,
  extractSqlStatements,
  matchDdlKeywords,
  maskDbPassword,
  normalizeDdlEntry,
  parseDdlFile,
  readDdlEntries,
} from "../src/services/ddl.ts"

/** 每个用例独立临时目录，结束后清理 */
const tempDirs: string[] = []
function makeTempDdlPath(): string {
  const dir = nodePath.join(tmpdir(), `amui-ddl-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  tempDirs.push(dir)
  mkdirSync(dir, { recursive: true })
  return nodePath.join(dir, "ddl.json")
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** 直接落一份 ddl.json 夹具（绕过服务函数，构造指定初始状态） */
function writeFixture(ddlPath: string, entries: unknown[], version = 1): void {
  writeFileSync(ddlPath, JSON.stringify({ version, entries }), "utf8")
}

/** 一条完整合法条目的夹具工厂 */
function makeEntry(overrides: Partial<DdlEntry> = {}): DdlEntry {
  return {
    id: `id-${Math.random().toString(36).slice(2, 10)}`,
    sessionID: "ses-test",
    agent: "db_admin",
    tool: "bash",
    command: "SELECT 1",
    matched: [],
    sqlStatements: [],
    status: "completed",
    directory: "/tmp/work",
    createdAt: 1700000000000,
    ...overrides,
  }
}

/** appendDdlEntry 入参夹具工厂（command 缺省为无密码查询） */
function makeInput(overrides: Partial<Parameters<typeof appendDdlEntry>[1]> = {}): Parameters<typeof appendDdlEntry>[1] {
  return {
    sessionID: "ses-test",
    agent: "db_admin",
    tool: "bash",
    command: "SELECT 1 FROM t",
    matched: [],
    status: "completed",
    directory: "/tmp/work",
    ...overrides,
  }
}

/** uuid v4 形态校验（第三段首位 4、第四段首位 8/9/a/b） */
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

describe("defaultDdlPath：默认存储路径", () => {
  it("落 ~/.config/opencode/amui/ddl/ddl.json", () => {
    const expected = nodePath.join(
      nodePath.join(nodeOs.homedir(), ".config", "opencode", "amui", "ddl"),
      "ddl.json",
    )
    expect(defaultDdlPath()).toBe(expected)
  })
})

describe("matchDdlKeywords：DDL 关键词检测", () => {
  it("大写 ALTER TABLE 命中", () => {
    expect(matchDdlKeywords("ALTER TABLE t1 ADD COLUMN c1 INT")).toEqual(["ALTER TABLE"])
  })
  it("小写 create table 命中并归一为大写", () => {
    expect(matchDdlKeywords("create table t2")).toEqual(["CREATE TABLE"])
  })
  it("纯查询不命中", () => {
    expect(matchDdlKeywords("SELECT * FROM t")).toEqual([])
  })
  it("DROP INDEX 命中", () => {
    expect(matchDdlKeywords("DROP INDEX i1")).toEqual(["DROP INDEX"])
  })
  it("注释里的 DDL 也命中（宽松审计原则）", () => {
    expect(matchDdlKeywords("-- ALTER TABLE x\nSELECT 1")).toEqual(["ALTER TABLE"])
  })
  it("一条命令多命中按出现顺序返回", () => {
    expect(matchDdlKeywords("ALTER TABLE a; DROP TABLE b")).toEqual(["ALTER TABLE", "DROP TABLE"])
  })
  it("多空白命中词归一为单空格", () => {
    expect(matchDdlKeywords("ALTER  TABLE t")).toEqual(["ALTER TABLE"])
  })
  it("动词无对象词不命中（CREATE 单独出现不算 DDL）", () => {
    expect(matchDdlKeywords("CREATE")).toEqual([])
  })
  it("空命令返回空数组", () => {
    expect(matchDdlKeywords("")).toEqual([])
  })
})

describe("matchDdlKeywords：DML 关键词检测", () => {
  it("UPDATE ... SET 命中并归一为 UPDATE SET", () => {
    expect(matchDdlKeywords("UPDATE t SET a = 1 WHERE id = 2")).toEqual(["UPDATE SET"])
  })
  it("INSERT INTO / REPLACE INTO / DELETE FROM 命中", () => {
    expect(matchDdlKeywords("INSERT INTO t (a) VALUES (1)")).toEqual(["INSERT INTO"])
    expect(matchDdlKeywords("REPLACE INTO t (a) VALUES (1)")).toEqual(["REPLACE INTO"])
    expect(matchDdlKeywords("DELETE FROM t WHERE id = 1")).toEqual(["DELETE FROM"])
  })
  it("DDL 与 DML 同条命令按出现顺序混合返回", () => {
    expect(matchDdlKeywords("UPDATE t SET a = 1; ALTER TABLE t ADD c INT")).toEqual([
      "UPDATE SET",
      "ALTER TABLE",
    ])
  })
  it("小写 DML 同样命中，UPDATE 缺 SET 不命中", () => {
    expect(matchDdlKeywords("update t set a = 1")).toEqual(["UPDATE SET"])
    expect(matchDdlKeywords("update t where a = 1")).toEqual([])
  })
  it("纯 SELECT 仍不命中", () => {
    expect(matchDdlKeywords("SELECT * FROM t WHERE id = 1")).toEqual([])
  })
})

describe("extractSqlStatements：从 shell 命令提取执行过的 SQL", () => {
  it("hk_otc.py 多个 -q 参数按顺序提取并拆分语句", () => {
    const cmd =
      'cd /x && python3 scripts/hk_otc.py scalar -q "SELECT 1" && python3 scripts/hk_otc.py query -q "SHOW CREATE TABLE otc_settlement_asset"'
    expect(extractSqlStatements(cmd)).toEqual([
      "SELECT 1",
      "SHOW CREATE TABLE otc_settlement_asset",
    ])
  })
  it("mysql -e 提取 DML 语句并去重", () => {
    const cmd =
      'mysql -h db -e "UPDATE t SET a = 1 WHERE id = 2; DELETE FROM t WHERE id = 3; UPDATE t SET a = 1 WHERE id = 2;"'
    expect(extractSqlStatements(cmd)).toEqual([
      "UPDATE t SET a = 1 WHERE id = 2",
      "DELETE FROM t WHERE id = 3",
    ])
  })
  it("python .execute 与 ddl 变量赋值提取（引号内分号不误拆）", () => {
    const cmd = `python3 -c "ddl = 'CREATE TEMPORARY TABLE t (id INT)'\\ncur.execute(ddl)\\ncur.execute('SELECT id FROM t WHERE name = \\\\'a;b\\\\'')"`
    const sql = extractSqlStatements(cmd)
    expect(sql).toHaveLength(2)
    expect(sql[0]).toBe("CREATE TEMPORARY TABLE t (id INT)")
    expect(sql[1].startsWith("SELECT id FROM t")).toBe(true)
  })
  it("grep/sed 文件检索不提取 SQL，返回空数组", () => {
    expect(
      extractSqlStatements('grep -rn "CREATE TABLE" --include="*.sql" migration/'),
    ).toEqual([])
    expect(extractSqlStatements('sed -n "/CREATE TABLE x/,/ENGINE/p" a.sql')).toEqual([])
  })
  it("空命令与非法入参返回空数组", () => {
    expect(extractSqlStatements("")).toEqual([])
    expect(extractSqlStatements(undefined as unknown as string)).toEqual([])
  })
})

describe("maskDbPassword：密码遮蔽三形态", () => {
  it("遮蔽 -p 短选项紧贴密码形态", () => {
    expect(maskDbPassword("mysql -pSecret123 -h host")).toBe("mysql -p*** -h host")
  })
  it("遮蔽 --password= 长选项形态", () => {
    expect(maskDbPassword("mysqldump --password=abc -h host")).toBe("mysqldump --password=*** -h host")
  })
  it("遮蔽 MYSQL_PWD= 环境变量形态", () => {
    expect(maskDbPassword("MYSQL_PWD=xyz mysql -h host")).toBe("MYSQL_PWD=*** mysql -h host")
  })
  it("无密码命中原样返回", () => {
    const cmd = "mysql -h host -e 'SELECT 1'"
    expect(maskDbPassword(cmd)).toBe(cmd)
  })
  it("独立 -p（后跟空格）不误伤", () => {
    const cmd = "mysql -p -h host"
    expect(maskDbPassword(cmd)).toBe(cmd)
  })
  it("长选项 --password=abc 不会被 -p 形态误伤（替换后仍是 --password=***）", () => {
    expect(maskDbPassword("mysql --password=abc")).toBe("mysql --password=***")
  })
  it("组合短选项 -wp密码 当前不遮蔽、原样返回（显性锁定）", () => {
    // 显性锁定：-p 形态正则要求 - 紧跟 p，组合短选项 -wp密码 中 p 前是字母，正则不命中，
    // 当前原样返回、不遮蔽。这是已知决策（简报三形态之外、MySQL CLI 不支持该形态）。
    // 未来若改正则扩大遮蔽范围，此断言会失败并提示同步更新该决策与报告说明。
    expect(maskDbPassword("-wpSecret123")).toBe("-wpSecret123")
  })
})

describe("parseDdlFile：文件内容解析与容错语义", () => {
  it("合法文件解析出 version 与 entries", () => {
    const parsed = parseDdlFile(JSON.stringify({ version: 1, entries: [makeEntry()] }))
    expect(parsed.version).toBe(1)
    expect(parsed.entries).toHaveLength(1)
  })
  it("非法 JSON 抛错（readDdlEntries 在外层 catch 后按空态处理）", () => {
    expect(() => parseDdlFile("{ 不是 JSON")).toThrow()
  })
  it("顶层非对象抛错", () => {
    expect(() => parseDdlFile("[]")).toThrow()
    expect(() => parseDdlFile("null")).toThrow()
    expect(() => parseDdlFile('"文本"')).toThrow()
  })
  it("version 不是 1 抛错（未知版本按损坏处理，防未来格式被静默清空）", () => {
    expect(() => parseDdlFile(JSON.stringify({ version: 2, entries: [] }))).toThrow()
  })
  it("entries 不是数组抛错", () => {
    expect(() => parseDdlFile(JSON.stringify({ version: 1, entries: {} }))).toThrow()
  })
})

describe("normalizeDdlEntry：宽容归一与未知字段保真", () => {
  it("残缺字段补默认值而非抛错", () => {
    const normalized = normalizeDdlEntry({ id: "x" })
    expect(normalized.id).toBe("x")
    expect(normalized.sessionID).toBe("")
    expect(normalized.agent).toBe("")
    expect(normalized.command).toBe("")
    expect(normalized.matched).toEqual([])
    expect(normalized.sqlStatements).toEqual([])
    expect(normalized.status).toBe("completed")
    expect(normalized.createdAt).toBe(0)
  })
  it("未知字段保真，matched 中非字符串项按残缺剔除", () => {
    const normalized = normalizeDdlEntry({
      id: "x",
      matched: ["ALTER TABLE", 42, null],
      extraKey: "keep-me",
    })
    expect(normalized.matched).toEqual(["ALTER TABLE"])
    expect((normalized as unknown as Record<string, unknown>).extraKey).toBe("keep-me")
  })
  it("非对象入参按空对象归一", () => {
    const normalized = normalizeDdlEntry(null)
    expect(normalized.id).toBe("")
    expect(normalized.status).toBe("completed")
  })
  it("status 仅显式 error 才归 error，非法值归 completed", () => {
    expect(normalizeDdlEntry({ status: "error" }).status).toBe("error")
    expect(normalizeDdlEntry({ status: "失败" }).status).toBe("completed")
  })
})

describe("readDdlEntries：缺失与损坏按空数组处理，绝不抛错", () => {
  it("文件缺失返回空数组", async () => {
    expect(await readDdlEntries(makeTempDdlPath())).toEqual([])
  })
  it("损坏 JSON 返回空数组而非报错，损坏原文件保持原样（读路径绝不写回）", async () => {
    const ddlPath = makeTempDdlPath()
    const corrupt = "{ 损坏的 JSON"
    writeFileSync(ddlPath, corrupt, "utf8")
    expect(await readDdlEntries(ddlPath)).toEqual([])
    expect(readFileSync(ddlPath, "utf8")).toBe(corrupt)
  })
})

describe("appendDdlEntry：追加、遮蔽、截断与容量淘汰", () => {
  it("落盘条目 command 已遮蔽密码、id 为 uuid v4", async () => {
    const ddlPath = makeTempDdlPath()
    const res = await appendDdlEntry(
      ddlPath,
      makeInput({ command: "mysql -pSecret123 -h db.host -e 'ALTER TABLE t1 ADD c1 INT'" }),
    )
    expect(res.ok).toBe(true)
    expect(res.pruned).toBe(0)
    const entries = await readDdlEntries(ddlPath)
    expect(entries).toHaveLength(1)
    expect(entries[0].command).toBe("mysql -p*** -h db.host -e 'ALTER TABLE t1 ADD c1 INT'")
    expect(entries[0].command).not.toContain("Secret123")
    expect(UUID_V4.test(entries[0].id)).toBe(true)
  })
  it("落盘条目自动写入从命令提取的 sqlStatements", async () => {
    const ddlPath = makeTempDdlPath()
    await appendDdlEntry(
      ddlPath,
      makeInput({
        command:
          'cd /x && python3 scripts/hk_otc.py query -q "UPDATE otc_settlement_asset SET amount = 1 WHERE id = 2"',
        matched: ["UPDATE SET"],
      }),
    )
    const entries = await readDdlEntries(ddlPath)
    expect(entries[0].sqlStatements).toEqual(["UPDATE otc_settlement_asset SET amount = 1 WHERE id = 2"])
  })
  it("集合检索命令 sqlStatements 为空数组", async () => {
    const ddlPath = makeTempDdlPath()
    await appendDdlEntry(
      ddlPath,
      makeInput({ command: 'grep -rn "CREATE TABLE" migration/', matched: ["CREATE TABLE"] }),
    )
    const entries = await readDdlEntries(ddlPath)
    expect(entries[0].sqlStatements).toEqual([])
  })
  it("超长命令遮蔽后截断至 COMMAND_MAX_LENGTH", async () => {
    const ddlPath = makeTempDdlPath()
    await appendDdlEntry(ddlPath, makeInput({ command: "x".repeat(COMMAND_MAX_LENGTH + 500) }))
    const entries = await readDdlEntries(ddlPath)
    expect(entries).toHaveLength(1)
    expect(entries[0].command.length).toBe(COMMAND_MAX_LENGTH)
  })
  it("容量未超时 pruned 为 0，条目按追加顺序保留", async () => {
    const ddlPath = makeTempDdlPath()
    writeFixture(ddlPath, [makeEntry({ id: "first" })])
    const res = await appendDdlEntry(ddlPath, makeInput())
    expect(res.ok).toBe(true)
    expect(res.pruned).toBe(0)
    const entries = await readDdlEntries(ddlPath)
    expect(entries.map((e) => e.id)).toEqual(["first", entries[1].id])
  })
  it("追加至 1001 条：返回 pruned 1、文件 1000 条、createdAt 最旧被淘汰（FIFO）", async () => {
    const ddlPath = makeTempDdlPath()
    const base = 1700000000000
    writeFixture(
      ddlPath,
      Array.from({ length: MAX_ENTRIES }, (_, i) => makeEntry({ id: `old-${i}`, createdAt: base + i })),
    )
    const res = await appendDdlEntry(ddlPath, makeInput())
    expect(res.ok).toBe(true)
    expect(res.pruned).toBe(1)
    const entries = await readDdlEntries(ddlPath)
    expect(entries).toHaveLength(MAX_ENTRIES)
    expect(entries.some((e) => e.id === "old-0")).toBe(false)
    expect(entries.some((e) => e.id === "old-1")).toBe(true)
    expect(entries.some((e) => e.id === `old-${MAX_ENTRIES - 1}`)).toBe(true)
  })
  it("损坏 JSON：readDdlEntries 先返回空数组，再写入时旧文件留 .bak 备份（内容为损坏原文）", async () => {
    const ddlPath = makeTempDdlPath()
    const corrupt = "{ 损坏的 JSON"
    writeFileSync(ddlPath, corrupt, "utf8")
    expect(await readDdlEntries(ddlPath)).toEqual([])
    await appendDdlEntry(ddlPath, makeInput())
    const dir = nodePath.dirname(ddlPath)
    const baks = readdirSync(dir).filter((f) => f.startsWith("ddl.json.bak"))
    expect(baks).toHaveLength(1)
    expect(readFileSync(nodePath.join(dir, baks[0]), "utf8")).toBe(corrupt)
    expect(await readDdlEntries(ddlPath)).toHaveLength(1)
  })
  it("未知字段写入后读出保真", async () => {
    const ddlPath = makeTempDdlPath()
    writeFixture(ddlPath, [{ ...makeEntry({ id: "with-extra" }), rowsAffected: 42 }])
    await appendDdlEntry(ddlPath, makeInput())
    const entries = await readDdlEntries(ddlPath)
    expect(entries).toHaveLength(2)
    expect((entries[0] as unknown as Record<string, unknown>).rowsAffected).toBe(42)
    expect((entries[0] as unknown as Record<string, unknown>).id).toBe("with-extra")
  })
})

/** ddl.list handler 类型断言：入参 { limit?, agent? }，出参 { version, entries } */
type DdlListHandler = (
  input: { limit?: number; agent?: string },
) => Promise<{ version: number; entries: DdlEntry[] }>

describe("handlers 接线：ddl.list", () => {
  it("createdAt 倒序 + limit 截取前 N 条", async () => {
    const ddlPath = makeTempDdlPath()
    writeFixture(ddlPath, [
      makeEntry({ id: "oldest", createdAt: 1700000000001 }),
      makeEntry({ id: "old", createdAt: 1700000000002 }),
      makeEntry({ id: "new", createdAt: 1700000000003 }),
      makeEntry({ id: "newest", createdAt: 1700000000004 }),
    ])
    const handlers = createHandlers({ configHome: makeTempDdlPath(), ddlPath })
    const list = handlers["ddl.list"] as unknown as DdlListHandler
    const res = await list({ limit: 2 })
    expect(res.version).toBe(1)
    expect(res.entries.map((e) => e.id)).toEqual(["newest", "new"])
  })
  it("agent 精确匹配过滤生效，倒序保持", async () => {
    const ddlPath = makeTempDdlPath()
    writeFixture(ddlPath, [
      makeEntry({ id: "a", agent: "db_admin", createdAt: 1700000000001 }),
      makeEntry({ id: "b", agent: "frontend_dev", createdAt: 1700000000002 }),
      makeEntry({ id: "c", agent: "db_admin", createdAt: 1700000000003 }),
    ])
    const handlers = createHandlers({ configHome: makeTempDdlPath(), ddlPath })
    const list = handlers["ddl.list"] as unknown as DdlListHandler
    const res = await list({ agent: "db_admin" })
    expect(res.entries.map((e) => e.id)).toEqual(["c", "a"])
    expect(res.entries.every((e) => e.agent === "db_admin")).toBe(true)
  })
  it("limit 缺省 50；文件缺失返回空态 version=1", async () => {
    const ddlPath = makeTempDdlPath()
    // 造 60 条验证缺省 limit=50 截取
    writeFixture(
      ddlPath,
      Array.from({ length: 60 }, (_, i) => makeEntry({ id: `e${i}`, createdAt: 1700000000000 + i })),
    )
    const handlers = createHandlers({ configHome: makeTempDdlPath(), ddlPath })
    const list = handlers["ddl.list"] as unknown as DdlListHandler
    const all = await list({})
    expect(all.entries).toHaveLength(50)
    expect(all.entries[0]?.id).toBe("e59") // createdAt 最大在前
    // 文件缺失 → 空态 version=1，不抛错
    const emptyHandlers = createHandlers({ configHome: makeTempDdlPath(), ddlPath: makeTempDdlPath() })
    const emptyList = emptyHandlers["ddl.list"] as unknown as DdlListHandler
    const empty = await emptyList({})
    expect(empty.version).toBe(1)
    expect(empty.entries).toEqual([])
  })
  it("防御：limit 非正数回落默认；agent 非字符串宽容按未过滤处理", async () => {
    const ddlPath = makeTempDdlPath()
    writeFixture(ddlPath, [
      makeEntry({ id: "a", createdAt: 1700000000001 }),
      makeEntry({ id: "b", createdAt: 1700000000002 }),
    ])
    const handlers = createHandlers({ configHome: makeTempDdlPath(), ddlPath })
    // 可选字段不进 objectShape fields（缺省字段会被 typeof undefined 误伤，与 insight.list 同款约束），
    // 非法值由 handler 宽容防御，这里绕过类型断言直调验证
    const list = handlers["ddl.list"] as unknown as
      (input: Record<string, unknown>) => Promise<{ version: number; entries: DdlEntry[] }>
    expect((await list({ limit: 0 })).entries).toHaveLength(2) // 非正数回落默认 50
    expect((await list({ limit: -1 })).entries).toHaveLength(2)
    expect((await list({ agent: 123 })).entries).toHaveLength(2) // 非 string 视为未过滤
  })
  it("契约校验：入参必须是对象，空入参放行", () => {
    const schema = Amui.methods["ddl.list"].input
    const notObject = schema["~standard"].validate("不是对象")
    expect("issues" in notObject && notObject.issues !== undefined).toBe(true)
    const ok = schema["~standard"].validate({})
    expect(!("issues" in ok) || ok.issues === undefined).toBe(true)
  })
})
