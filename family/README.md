# 家庭账号与同步

家长可以用昵称注册，创建多个学生档案。为每个孩子单独设置学生账号后，该账号只能读取、录入和修改自己的题库。一个学生档案最多有一个学生账号。家长与学生均可同时在多台设备登录同一站点。家长修改或关闭学生登录权限会让该学生的旧会话全部失效。请勿把家长密码交给学生。共享设备用完请退出家庭账号，并留意设备上另行保存的本地题库和导出文件。

## 服务与数据

根目录的 `server.mjs` 使用 Node.js 24 自带的 `node:sqlite`，启动自动执行 [schema.sql](./schema.sql)。开发机可能显示 SQLite 实验性功能提示。默认数据库是 `data/family.sqlite`。可用 `SHITI_DATA` 指定专用持久目录，放在网站静态目录以外，限制为仅服务账号可读写。

- `users` 存放账号、口令校验值以及学生账号对应的档案 ID。学生 ID 为空时为家长。账号 3 至 40 字符，支持汉字、英文字母、数字、点、下划线和短横线，英文字母忽略大小写。密码 8 至 128 字符。请保管好家长密码，当前没有短信或邮件找回。
- `students` 存放家长 ID、昵称、修订号、创建和修改时间，以及完整的 JSON 档案。档案沿用前端 State 结构，包含图片、题目、历次复习、试卷和设置。服务器按会话和路径中的档案 ID 验证权限，不通过 JSON 中的标识授权。
- `sessions` 只存会话令牌摘要、账号 ID 和过期时间。服务器时间字段为 Unix 毫秒，学习日期由应用按北京时间记录。会话固定有效 14 天。删除学生会级联删除学生账号及其会话，注销家庭会删除该家庭的所有档案、账号及会话。外部备份、已打印试卷和下载副本需另行清理。
- `family_storage` 记录整个数据库的存储方式。加密库还包含一条用于启动时校验密钥的认证密文，密钥本身由服务器单独保管。
- 仅同步本次提交的完整档案，每份档案上限 100 MiB，包含图片的 Base64 编码。每次保存都需要传输整个档案。长时间积累的题库应定期导出归档。多端同时修改会提示版本冲突，先导出未同步内容，再重新加载并核对，需要时手动补录。数据库没有独立的历史版本或回收站。该设计用于小规模家庭部署。

## 部署与备份

1. 使用独立域名和 HTTPS 反向代理，设置 `SHITI_HOSTNAME` 为实际请求的 Host，设置 `SHITI_SECURE_COOKIE=1`。代理保留原始 Host，禁止缓存 API，允许至少 101 MiB 的请求，按真实来源限制请求频率。家庭模块按直连地址每分钟最多接受 30 次账号操作，代理后的请求可能共用此限额。单机本地测试可用默认回环地址和普通 HTTP。
2. 注册完成可设 `SHITI_REGISTRATION=closed` 并重启，限制其他家庭自行注册。此选项不限制已有家庭创建学生。生产部署还应限制站点访问范围，对存储磁盘和备份实施加密与访问控制。默认家庭档案为明文。要启用档案加密，请在首次启动前按下一节配置。
3. 家庭日常备份优先用应用导出。运维全库备份时，可先停止服务后完整复制专用数据目录，包含可能存在的 WAL 文件。恢复前保留当前目录副本，停止服务，恢复完整备份到独立目录，再指向该目录启动。恢复旧备份会回退权限、删除状态和会话记录，应核对账号权限并清空 sessions 表以要求重新登录。
4. 口令使用单独随机盐和 scrypt，参数为 N=32768、r=8、p=3。会话使用随机 32 字节令牌及 HttpOnly、SameSite=Strict Cookie，开启安全 Cookie 时使用 Secure 和 __Host- 前缀。设计参考 [OWASP 密码存储说明](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#scrypt) 和 [OWASP 会话说明](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#cookies)。

## 可选的家庭档案加密

此项由服务器管理员设置。学生和家长使用界面时无需配置密钥。

### 新建加密库

首次启动前，把 `SHITI_DATA` 指向新的专用目录，`SHITI_DATA_KEY_FILE` 指向服务器上独立密钥文件的**绝对路径**。文件必须正好是 32 个随机原始字节，不能使用口令、十六进制文本、Base64 文本或附带换行的内容。实际随机性由生成方式保证，程序检查文件类型、路径和长度。

例如在 Linux 或 macOS 上以运行服务的账号执行以下命令。密钥目录应与数据目录、静态网站和源码分开。示例用独占创建避免误覆盖已有密钥。只在初始化时生成一次，后续启动请持续挂载同一个文件并保留两个环境变量。

```sh
export SHITI_DATA="$HOME/shiti-data-encrypted"
export SHITI_DATA_KEY_FILE="$HOME/.shiti-secrets/family.key"
mkdir -p -m 700 "$HOME/.shiti-secrets"
node -e 'require("node:fs").writeFileSync(process.env.SHITI_DATA_KEY_FILE, require("node:crypto").randomBytes(32), { mode: 0o600, flag: "wx" })'
npm start
```

未设置该变量时，新库使用明文模式，也可以打开既有明文库。加密库启动时会验证密钥，缺失、错误或校验记录损坏均会停止启动。已有明文库配置密钥后也会停止启动。系统不会自动切换模式、重写原库或重建密钥。

### 迁移和恢复

1. 切换模式或更换密钥前，先暂停其他设备的编辑，按学生逐一导出应用备份，核对数量并妥善保管。保留旧库的完整运维备份和对应的旧密钥。应用导出的 JSON 为明文。
2. 为新库使用全新数据目录。按目标模式配置服务后，重新注册家庭账号、创建各个学生档案，在对应档案里分别导入备份。导入会覆盖所选档案的现有数据。重新设置每个学生的登录权限，核对题目、题图、复习记录和试卷。应用备份不迁移登录凭据、权限或会话。
3. 运维恢复整个加密库需要原数据库与同一把密钥。两者分别备份，存放在权限隔离的位置，定期在独立环境中验证可恢复性。遗失全部密钥副本后无法通过家长密码恢复库内密文。切勿将密钥提交到源码仓库、网页静态目录或随数据库打包。

### 保护范围

启用后，`students.state` 保存包含 `_shitiEncrypted`、`iv`、`tag`、`ciphertext` 的 JSON 对象。服务端通过 Node.js 内置 AES-256-GCM 对整份档案加密，每次写入使用随机 12 字节 IV 和 16 字节认证标签，并把学生 ID 作为关联数据。读出时验证身份绑定和完整性。加密前单份档案仍以 100 MiB 为限，密文的 Base64 编码约增加三分之一存储量。实现参考 [Node.js 加密接口文档](https://nodejs.org/docs/latest-v24.x/api/crypto.html) 和 [OWASP 密钥与数据分离建议](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html#separation-of-keys-and-data)。

此设置仅保护家庭数据库中的档案内容，包括题目、题图、答案和复习历史。学生 ID、昵称、账号、角色关系、版本、时间及数据大小等元信息仍可见。该功能不防止整库回滚或授权服务器读取数据。浏览器本机题库、导出文件、打印件及服务运行时的明文数据均需单独保护。请继续使用 HTTPS、访问控制和受保护的磁盘。

## 接口约定

以下路径均带前缀 `/api/family`，写入正文使用 application/json。会话结果包含 user 和 students，未登录时为 null 和空数组。错误返回相应 HTTP 状态和中文 error 字段。

| 方法与路径 | 请求体 | 成功结果 |
| --- | --- | --- |
| GET /session | 无 | 当前会话 |
| POST /register | username, password, name, state | 家长会话和首个学生 |
| POST /login | username, password | 当前会话 |
| POST /logout | 空对象 | 空会话 |
| POST /students | name, state | 更新后的会话 |
| GET /students/:id | 无 | id, name, revision, state |
| PUT /students/:id | revision, state, 可选 name | id, name, revision，版本过期返回 409 |
| PUT /students/:id/access | username, password，或空对象撤销 | 更新后的会话 |
| DELETE /students/:id | 无 | 更新后的会话 |
| DELETE /account | password | 空会话 |

## 验证

在项目根目录运行 `node --test family/family.test.mjs`，允许监听回环地址。测试使用临时数据库、临时密钥和合成记录，覆盖跨家庭访问拒绝、同家庭的学生隔离、撤权、级联删除、并发更新、数据重启恢复、会话过期、输入校验与限流。另验证明文旧库兼容、密钥缺失或错误时拒绝启动、加密读写、学生 ID 绑定及完整性校验。未执行公网压力测试或独立安全审计。
