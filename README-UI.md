# Cloud Mail UI 现代化改造（5 套可切换主题）

本仓库是 [maillab/cloud-mail](https://github.com/maillab/cloud-mail) 的 fork（[fuofox/CloudMail](https://github.com/fuofox/CloudMail)），
在上游基础上增加了现代化的多主题 UI。**后端（mail-worker）与 API 未做任何修改**，主题系统全部在前端、且以新增文件为主，方便持续同步上游更新。

## 5 套主题

在 **设置 → 主题样式** 中以卡片形式选择，选中即时生效，选择保存在浏览器 localStorage（key: `cloud-mail-theme`），刷新/重新登录后保持。

| 主题 | id | 风格 |
|---|---|---|
| Linear 极简（默认） | `linear` | 灰白底、靛蓝 `#5e6ad2` 强调、细边框 |
| Gmail 清新 | `gmail` | 浅蓝底、白色圆角卡片、胶囊写信按钮 |
| 深色 Pro | `dark` | 纯黑底、紫色 `#7c6cff` 强调（Superhuman 风） |
| iCloud 毛玻璃 | `icloud` | 渐变底 + 半透明模糊、苹果蓝 `#007aff` |
| Notion 暖纸 | `notion` | 米白底、暖黄点缀、克制圆角 |

实现方式：`<html data-theme="...">` + CSS 变量（design tokens）。项目原有自定义变量与 Element Plus 变量
（`--el-color-primary`、`--el-bg-color`、`--el-text-color-*`、`--el-border-color-*`、`--el-fill-color-*` 等）
在每套主题下统一覆盖，按钮/输入框/弹窗/下拉/表格等组件自动跟随主题；深色主题同时启用 Element Plus 的 `dark` 类。

## 改动文件清单

### 新增文件（主题系统主体，同步上游时一般不冲突）
- `mail-vue/src/theme/themes.js` — 主题元数据、应用/持久化逻辑
- `mail-vue/src/theme/themes.css` — 5 套主题的 CSS 变量与全局圆角/质感覆盖
- `README-UI.md` — 本文件

### 修改的上游文件（刻意保持最少、集中在入口）
- `mail-vue/src/main.js` — 引入 `themes.css` 并在挂载前应用已存主题（防闪烁），+3 行
- `mail-vue/src/App.vue` — 启动时同步 ui store 的 theme/dark 状态，+2 行
- `mail-vue/src/store/ui.js` — 新增 `theme` 状态与 `setTheme` action，并加入持久化
- `mail-vue/src/components/theme-selector/index.vue` — 原明/暗两卡片改为 5 套主题卡片（此组件本就是主题入口）
- `mail-vue/src/layout/aside/index.vue` — 侧边栏写死颜色改为主题变量（`--aside-text` 等），使浅色主题下侧边栏可读
- `mail-vue/src/views/login/index.vue` — 登录页背景改为 `var(--login-background)`，1 行
- `mail-vue/src/i18n/zh.js` / `en.js` — 新增 5 个主题名文案

未修改：`mail-worker/` 全部后端代码与 API、邮件收发逻辑、路由与权限。

## 本地预览

```bash
cd mail-vue
pnpm install   # 或 npm install
pnpm dev       # vite --mode dev
```

登录后进入「设置 → 主题样式」切换 5 套主题。

## 构建与部署（沿用上游流程）

```bash
cd mail-vue
pnpm build     # vite build --mode release，产物输出到 ../mail-worker/dist
```

前端产物由 mail-worker 一并部署到 Cloudflare Workers，部署步骤与上游文档一致
（见上游 README / doc 目录），主题改造不改变部署方式。

## 同步上游更新

本 fork 的 remote 约定：`origin` = fuofox/CloudMail（自己的 fork），`upstream` = maillab/cloud-mail（上游）。

```bash
git remote add upstream https://github.com/maillab/cloud-mail.git   # 仅首次
git fetch upstream
git merge upstream/main
# 解决冲突后
git push origin main
```

冲突处理原则：
- `mail-vue/src/theme/` 与 `README-UI.md` 是本 fork 新增文件，上游不会有同名文件，直接保留本 fork 版本。
- 入口文件（`main.js`、`App.vue`、`store/ui.js`）冲突时：保留上游的新逻辑，同时保留主题相关的那几行引入/状态。
- `theme-selector/index.vue` 冲突时保留本 fork 的 5 主题版本（它依赖 `src/theme/themes.js`）。
- `aside/index.vue`、`login/index.vue`、i18n 冲突时：以变量引用（`var(--aside-text)` 等）为准合并，避免把写死颜色带回来。
- 合并后跑一次 `cd mail-vue && pnpm build` 验证，并检查设置页主题切换正常。

## 二次优化（简约化 + 三栏可拉伸）

- 三栏可拖拽：导航栏与账号栏右侧有分隔条，拖动调整宽度（导航 180–380px、账号 210–460px），宽度存 localStorage `cloud-mail-panes`，双击分隔条恢复默认（248/280px）。实现：`mail-vue/src/theme/panes.js` + `mail-vue/src/components/resize-handle/`，CSS 变量 `--cm-aside-width` / `--cm-account-width` 驱动。窄屏（导航 ≤1024px、账号 ≤767px）隐藏分隔条，保持原响应式。
- 扁平线性图标：`mail-vue/src/theme/flat-icons.js` 注册 Lucide 风格单色线性图标集（`lucide:*`，currentColor 跟随主题），替换侧边栏、账号卡片、邮件列表/状态、阅读页、写信、附件类型等原彩色拟物图标；星标/全部收取状态用主题强调色。
- 简约样式层：`mail-vue/src/theme/minimal.css`（themes.css 之后引入）弱阴影、扁平账号卡片、干净列表分隔、克制未读圆点、空状态插图灰度弱化，全部走主题变量，5 套主题通用。

## 三次优化（发件选择 + 三栏同屏）
- 写信窗口发件人下拉：可选当前用户全部邮箱账号，默认当前账号；回复/转发自动匹配原邮件收件账号（accountId → 收件地址 → 同域名）。
- 桌面宽屏（≥1366px）邮件列表与阅读区并排（收件箱/星标/已发送/全部邮件），列表栏可拖拽（300–640px，localStorage 持久化，双击恢复），选中行高亮；窄屏保持整页跳转阅读。

## 四次优化（取消账号栏 + 账号增删整合到用户列表）
- 移除第二栏「账号栏」，界面为导航 / 邮件列表 / 阅读区三栏；三栏同屏阈值下调为 ≥1200px，列表栏拖拽保留，账号栏宽度逻辑已清理。
- 默认全部收取：登录/初始化时前端将当前账号 allReceive 置 1，收件箱/已发送默认显示全部域名账号邮件；写信发件人下拉、回复自动匹配不受影响。
- 账号增删整合到「用户列表」：操作 → 账号 弹窗内可查看/删除该用户邮箱账号；对自己一行额外显示新增表单（用户名 + 域名下拉，复用 /account/add 接口与校验，含 Turnstile 人机验证）。后端 /account/add 按当前登录用户作用域，故管理员给其他用户加账号仍需对方自行添加或新建用户。

## 五次优化（借鉴现代邮局布局，原创实现）
- 导航顶部用户信息区（首字母头像+名称/邮箱）、深色快捷切换（切深色 Pro/切回上次浅色主题）、设置入口；邮箱账号切换下拉（全部邮箱/单账号过滤列表）+复制地址；邮件/管理分组；收起导航栏图标模式（持久化）。
- 列表全部/未读页签（前端过滤已加载列表，后端无未读过滤参数）、发件人首字母头像、验证码胶囊标签点击复制。
- 阅读区顶部工具栏（删除/星标/回复/转发/更多菜单/全屏/关闭）、发件人头像信息行、验证码大卡片点击复制、远程图片默认屏蔽+点击加载、底部回复/转发大按钮。
- 系统设置/个人设置/分析页卡片化样式（`mail-vue/src/theme/polish.css`，跟随主题变量）。
- 未做（后端不支持）：归档/稍后提醒/垃圾邮件文件夹、文件夹与标签、安全评估/认证徽标、收信规则、标未读接口、存储配额与常用联系人统计。

## 后端补充第一批（脱离上游：标未读 / 归档 / 垃圾邮件 / 存储统计）

自此 fork 开始改后端，与上游 maillab/cloud-mail 偏离；同步上游时以下文件需手动合并：
`mail-worker/src/entity/email.js`、`const/entity-const.js`、`init/init.js`、`service/email-service.js`、
`api/email-api.js`、`lib/email-list-columns.js`，以及前端 folder 视图与列表/阅读/设置相关文件。

- 数据模型：`email` 表新增 `folder INTEGER NOT NULL DEFAULT 0`（0 收件箱 / 1 已归档 / 2 垃圾邮件，仅收件 type=0 使用，发件恒 0）+ 索引 `idx_email_user_folder`。迁移在 `init.js` 的 `forkDB()`（ALTER 失败即跳过，幂等；新装库同样走此迁移）。现有邮件默认 folder=0，不丢数据。
- 接口（均需登录、校验邮件归属当前用户）：
  - `PUT /email/unread {emailIds:[...]}` 标为未读（与已有 `/email/read` 对称，支持批量）。
  - `PUT /email/move {emailIds:[...], folder:0|1|2}` 移动收件到收件箱/归档/垃圾（批量）。
  - `GET /email/list?...&folder=0|1|2` 收件列表按 folder 过滤（默认 0）；已发送忽略 folder。`/email/latest` 只推收件箱新信。
  - `GET /email/storage` 当前用户存储统计：邮件总数/收/发/未读/归档/垃圾数、正文字节（text+content 的 UTF-8 字节）、附件数与附件字节（attachments.size 合计）。口径：未物理删除（is_del=0）的邮件；附件按 user_id 统计。无配额上限，前端只显示已用量与正文占比条。
- 可见性：归档/垃圾邮件不再出现在收件箱；星标列表跨文件夹保留（归档星标邮件仍在星标中）；管理员「全部邮件」不按 folder 过滤，不受影响。
- 前端入口：导航「已归档」「垃圾邮件」列表页（复用列表/阅读组件，含全部/未读页签）；列表右键菜单与批量工具栏（标未读/归档/移回收件箱/移入垃圾）；阅读区工具栏归档/移回收件箱/垃圾图标 + 更多菜单标为未读；个人设置存储容量卡片。
- 本批只做手动移动，不做垃圾自动判定；稍后提醒、文件夹/标签、收信规则、安全评估留待后续批次。

## 后端补充第二批（文件夹 / 标签 / 收信规则）

与上游偏离文件新增：`mail-worker/src/entity/organize.js`、`service/organize-service.js`、
`service/rule-service.js`、`api/organize-api.js`、`hono/webs.js`、`email/email.js`、
`service/star-service.js`，以及前端 `request/organize.js`、`store/organize.js`、
`views/organize-list/`、`views/rules/`、导航/列表/阅读相关文件。

- 数据模型（迁移在 `init.js` 的 `forkDB()`，全部 IF NOT EXISTS / ALTER 失败跳过，幂等）：
  - `email.custom_folder_id INTEGER NOT NULL DEFAULT 0`：自定义文件夹归属，与第一批 `email.folder`
    枚举（0收件箱/1归档/2垃圾）区分。收件箱列表只显示 custom_folder_id=0；移到自定义文件夹时
    folder 置 0；归档/垃圾/移回收件箱时 custom_folder_id 清 0。
  - `mail_folder(folder_id, user_id, name, sort, create_time)`，同用户名称唯一（NOCASE）。
    删除文件夹时其中邮件 custom_folder_id=0、folder=0 回落收件箱，不丢信。
  - `mail_tag(tag_id, user_id, name, color, sort, create_time)` + `email_tag(email_id, tag_id, user_id)`
    多对多（复合主键）。删除标签只删关联，邮件不受影响；物理删邮件时清理 email_tag。
  - `mail_rule(rule_id, user_id, name, enabled, match_type, conditions, actions, sort, create_time)`，
    conditions/actions 为 JSON。条件：fromContains/fromDomain/toContains/toDomain/subjectContains
    （空不参与，match_type=any 任一/all 全部；域名匹配含子域名）。动作：moveToFolderId、tagId、
    archive、spam、markRead、forwardTo（message.forward）、delete（软删 is_del=1）、stopProcessing。
- 收信执行：`email/email.js` 入库 completeReceive 后、WS 推送与 TG/转发/webhook 通知前，
  调用 `ruleService.applyOnReceive` 按 sort 顺序执行规则所属用户的启用规则；失败只记日志不阻断收信。
  `/email/latest` 只返回收件箱（folder=0 且 custom_folder_id=0）新信，规则移走的邮件不弹回收件箱。
- 接口（均需登录、校验归属当前用户）：
  - 文件夹：`GET /folder/list`（含 total/unreadTotal）、`POST /folder/add`、`PUT /folder/update`、
    `DELETE /folder/delete?folderId=`、`PUT /email/moveToFolder {emailIds, customFolderId}`（0=收件箱）。
  - 标签：`GET /tag/list`（含 total）、`POST /tag/add`、`PUT /tag/update`、`DELETE /tag/delete?tagId=`、
    `PUT /email/tag {emailIds, tagId, remove}`。
  - 规则：`GET /rule/list`、`POST /rule/add`、`PUT /rule/update`、`PUT /rule/toggle`、`DELETE /rule/delete?ruleId=`。
  - `GET /email/list` 新增 `customFolderId`（指定文件夹）、`tagId`（标签过滤）、`folder=-1`（不限文件夹，
    标签视图跨收件箱/归档/垃圾/自定义文件夹）；列表项附加 `tags` 数组（星标列表同样附加）。
- 前端入口：导航「文件夹」「标签」分组（+ 新建、悬停菜单重命名/删除、未读/总数徽标）、
  邮件组「收信规则」管理页（列表/启停/新建编辑表单/空状态）；文件夹与标签列表页复用列表/阅读组件
  （含全部/未读页签、三栏同屏）；列表右键与批量工具栏「移到文件夹/打标签」；列表项与阅读区标签胶囊；
  阅读工具栏文件夹/标签下拉。
- 取舍：规则只作用于新收邮件，不回溯已有邮件；转发动作受 Cloudflare Email Routing
  目标地址验证限制（未验证地址转发会失败并记日志）；标签视图跨文件夹，文件夹视图只看该文件夹。

## 系统设置整合（2026-12-22，预览方案1）

- 系统设置页改为左侧二级导航：基本设置 / 外观设置（原个性化设置改名）/ 邮件设置 /
  邮件推送 / 对象存储 / 安全登录（合并 Turnstile 人机验证、Workers AI、OAuth2 三张卡）/
  系统公告（含关于）。点击分组右侧只显示该组；窄屏（≤820px）二级导航横向滚动。
- 顶部搜索设置项：按 i18n 标签与关键词（Token/主题/OAuth/Turnstile/S3/Telegram 等）匹配，
  自动切换到对应分组、滚动定位并高亮该行约 1.8 秒。
- 外观设置新增「主题样式」行，复用个人设置的 ThemeSelector（5 套主题）；其余设置项与
  功能全部保留，后端 API 未改。改名同步 i18n：customization=外观设置/Appearance，
  新增 securityLogin=安全登录/Security & Login、searchSettings 搜索占位文案。

## 后端补充第三批（稍后提醒 / 安全评估）

与上游偏离文件新增：`mail-worker/src/utils/auth-assess.js`、`email/email.js`、
`service/email-service.js`、`service/organize-service.js`、`api/email-api.js`、
`entity/email.js`、`lib/email-list-columns.js`、`init/init.js`、`index.js`（scheduled），
以及前端 `components/snooze-picker/`、`views/snoozed/`、`utils/auth-badge.js`、
`request/email.js`、路由/导航/列表/阅读/i18n 相关文件。

- 数据模型（迁移在 `init.js` 的 `forkDB()`，逐列 ALTER 失败跳过，幂等）：
  - `email.snooze_until INTEGER`（epoch 毫秒，NULL 未设置）+ 部分索引 `idx_email_snooze`。
  - `email.auth_spf/auth_dkim/auth_dmarc TEXT NOT NULL DEFAULT 'unknown'`、
    `email.risk_score INTEGER`（NULL=未评估）。旧邮件默认 unknown/NULL，前端显示未评估不误报。
- 稍后提醒：
  - `PUT /email/snooze {emailIds:[...], snoozeUntil:<epoch毫秒>|null}` 设置/取消（批量、仅收件、
    校验归属；时间须为将来，上限一年）。
  - 提醒中邮件从收件箱隐藏（`GET /email/list` 收件箱过滤 snooze_until 未到期；
    `/email/latest` 不推送提醒中邮件）；归档/垃圾/自定义文件夹/标签/星标视图不受影响。
    `GET /email/list?snoozed=1&folder=-1` 为稍后提醒视图（不限 folder，只看未到期）。
  - 到期唤醒：清 snooze_until、回落收件箱（folder=0、custom_folder_id=0）、标未读。
    手动移动（归档/垃圾/移回收件箱/移到自定义文件夹）自动取消提醒。
  - **cron 要求**：`wrangler.toml` 的 `[triggers] crons` 需包含 `"*/5 * * * *"`
    （每 5 分钟 `wakeSnoozed` 全量唤醒；原每小时 cron 也会顺带唤醒）。
    仓库示例配置 `wrangler-action.toml`/`wrangler-test.toml` 已同步。
    兜底：打开邮件列表/拉取 latest 时先唤醒当前用户到期提醒，cron 缺失也不丢提醒，
    只是要等下次打开页面才恢复。
  - 前端入口：阅读工具栏时钟图标、列表右键/批量工具栏时钟图标，弹出时间选择
    （1 小时后/今晚 20:00/明天 9:00/下周一 9:00/自定义）；导航「稍后提醒」列表
    （显示提醒时间，可取消）；阅读区提醒横幅可取消。
- 安全评估：
  - 收信时解析 `Authentication-Results`（Cloudflare Email Routing 注入，
    取 `message.headers` 与 PostalMime 解析头合并），提取 spf/dkim/dmarc 结果
    （同一机制多条：任一 pass 为 pass，无 pass 且有 fail 为 fail）与域名对齐信号
    （DKIM header.d / SPF smtp.mailfrom 与 From 域名不一致扣分）。
    无头或解析不到任何结果：三项 unknown、risk_score=NULL（未评估，不造假）。
  - 风险评分（0–100，越高越危险）：SPF pass 0 / softfail·neutral·none +15 / fail +40 /
    unknown +10；DKIM pass 0 / none +20 / fail +40 / unknown +10；
    DMARC pass 0 / none +20 / fail +60 / unknown +10；域名不对齐 +10。
    等级：<25 低风险，25–59 中风险，>=60 高风险（DMARC fail 单独即高风险）。
  - 前端：列表项认证徽标（盾牌图标，绿/黄/红，悬停显示已认证 n/3 与风险分）；
    阅读区发件人旁「已认证 n/3」徽标 + 安全评估条（低/中/高风险+分数，
    展开看 SPF/DKIM/DMARC 各自结果与说明）；未评估显示「未评估」。

## 导航整合（2026-12-22）

- 「分析页」改名「邮件分析」（en: Mail Analytics）。
- 「用户列表」「权限控制」「注册密钥」并入系统设置左侧二级导航
  （分组 users/permissions/regkey，嵌入原页面组件，功能不变）；
  导航管理组只保留邮件分析、全部邮件、系统设置。
- 旧路由 /all-users、/role、/invite-code 重定向到
  /system-settings?group=users|permissions|regkey；系统设置分组按
  setting/user/role/reg-key 权限分别显隐，搜索可跳新增分组。

## 导航细节（2026-12-22）

- 导航顶部用户信息区只显示头像+用户名（不再显示邮箱地址）；
  邮箱切换下拉全部收取时显示默认（主账号）邮箱名，选中单个账号
  显示该邮箱；下拉旁复制按钮已去除；「撰写邮件」下方「邮件」
  分组标题已去除（文件夹/标签/管理分组标题保留）。
- 导航改名依次：收件箱、发件箱、草稿箱、星标箱、已归档、
  垃圾箱、稍后提醒、收信规则、个人设置（新 i18n 键
  sentBox/starBox/spamBox，页面标题同步；原 sent/starred/spam
  键保留给状态/筛选文案）。

## 多域名后台入口（2026-12-22）

9 个邮箱域名全部以 `mail.` 前缀作为后台入口（mail.ciceng.org、mail.fuofox.com、mail.ciceng.com、mail.ciceng.net、mail.ef.cd、mail.omail.app、mail.tot.li、mail.zuijia.de、mail.puqu.de），指向同一 Worker，账号数据互通（登录状态按域名隔离）。`wrangler.toml`（本地不提交）routes 写法：

```toml
routes = [
  { pattern = "mail.ciceng.org", custom_domain = true },
  { pattern = "mail.fuofox.com", custom_domain = true },
  # …其余域名同理
]
```

## 红尘云邮整合第 1 批（低风险速赢，2026-12-23）

整合来源：[kxx4988/cloud-mail-hongchen](https://github.com/kxx4988/cloud-mail-hongchen)（红尘云邮，
maillab/cloud-mail 二次开发，MIT 协议）。本批按本 fork 的 UI/数据模型适配重写，未搬其页面文件，
无 D1 变更：

- AI 验证码换模型：默认模型 `@cf/meta/llama-3.1-8b-instruct-fast` → `@cf/daily-co/phonellm-mini-alpha-2`
  （`ai_model` 环境变量仍可覆盖）；解析兼容 phonellm 的 OpenAI 风格 `choices` 响应与 llama 的
  `response` 响应。部署前已在账号上实测：验证码/字母码正确提取、纯订单号不误判、无码返回空。
- 主题跟随系统：主题选择新增「跟随系统」（浅色 Linear / 深色 Pro），监听
  `prefers-color-scheme` 变化实时切换，选择持久化（localStorage `cloud-mail-theme=system`）。
- 删除二次确认：所有列表右键单封删除统一弹确认（批量删除、阅读区删除原本已有）。
- 来源标签：全部邮件列表主题行前加来源徽标（收件箱/发件箱/已归档/垃圾箱/文件夹，
  按 type/folder/customFolderId 判断）。
- 垃圾箱「屏蔽此发件人」：右键菜单快捷按钮，确认后写入现有收信规则
  （发件人包含该地址 → 移入垃圾箱），已存在相同规则时提示不重复建；不新建 spam_rule 表。

同批附带防白屏修复（Jeremy 2026-12-23 批准）：`vite:preloadError` 时 30 秒内至多自动刷新一次
拿新版 chunk；PWA 改 autoUpdate + skipWaiting + clientsClaim，部署后旧标签页自动接管新版。
是否真正解决刷新打不开，需在真实浏览器普通刷新确认。

## 红尘云邮整合第 2 批（联系人/通讯录，2026-12-23）

整合来源同第 1 批（kxx4988/cloud-mail-hongchen，MIT）。后端移植其 contact
表 + api/service/dao（userId 一律取登录态、请求体 userId 被忽略，管理员也不能
看他人联系人），`forkDB()` 幂等迁移纯新增 `contact` 表与唯一索引
`uniq_contact_user_email(user_id, email)`，不改现有表；部署前已备份 D1。
前端按本 fork 风格重写，未搬其页面文件：

- 左侧导航「收信规则」与「个人设置」之间新增「联系人」入口（/contacts）：
  搜索、增删改、写信、查看往来。
- 写信联想：通讯录 ∪ 最近联系人合并，收件人/抄送/密送输入按姓名或邮箱匹配，
  候选显示「姓名 <邮箱>」；选联系人弹窗同步显示姓名列。
- 邮件详情发件人区新增「查看往来」（收发双向合并、时间倒序）与
  「添加联系人」（已在通讯录时隐藏），不改变阅读工具栏高度。

## 红尘云邮整合第 3 批（列表增强，2026-12-23）

整合来源同第 1 批（kxx4988/cloud-mail-hongchen，MIT），按本 fork 三栏/扁平图标
风格适配重写，无 D1 变更：

- 跨账号全局搜索：导航邮箱切换器下方新增搜索框，回车进入 /search?q=；
  后端 `GET /email/list?global=1&searchType=all` 跨本人全部账号（9 域名）、
  收发与文件夹不限，一框搜主题/发件人/收发地址/正文，权限强制限本人
  （userId 取登录态）；结果标注来源徽标（收件箱/发件箱/已归档/垃圾箱/文件夹）
  与所属账号邮箱，点击进阅读（三栏同屏/窄屏整页均可）。
- 无人收件独立入口：管理组新增「无人收件」（/noone，仅 all-email:query
  权限可见，普通用户不可见），复用全部邮件接口 type=noone（status=7），
  列表标注投递地址，可阅读/删除。
- 统一排序：列表工具栏右侧新增排序切换（最新在前/最早在前），收件箱/
  发件箱/星标箱/已归档/垃圾箱/稍后提醒/文件夹/标签/全部邮件/无人收件/
  全局搜索共用同一状态（localStorage `cloud-mail-list-order`，默认最新在前）；
  后端 list/allList/star list 新增 `order=asc|desc` 参数（兼容旧 timeSort）。
- 账号图钉：邮箱切换下拉每个账号右侧加图钉按钮，复用既有
  /account/setAsTop 置顶并刷新顺序。

## 红尘云邮整合第 4 批（Telegram 管理员层，2026-12-23）

整合来源同第 1 批（kxx4988/cloud-mail-hongchen，MIT），只做管理员站点 bot，
不做用户级 notify_bind。未配置 token/chat 时全部 TG 功能静默禁用，邮局其余
功能不受影响；token 由管理员填入系统设置，不经聊天/代码仓库。

- 推送细化开关：setting 新增 tg_push_normal / tg_push_noone / tg_push_spam
  （默认开/开/关，forkDB 幂等迁移，SETTING_VERSION 301）；收信规则执行后
  再推送，被规则移入垃圾箱按垃圾开关决定、被规则删除不推送；与规则
  forward 邮箱动作互不影响。沿用 tg_bot_token/tg_chat_id 字段平滑迁移。
- 命令查询：POST /api/telegram/webhook + setMyCommands，/start /inbox /sent
  /star /spam /noone /deleted /more /webmail /cancel；列表 inline 按钮翻页、
  点开详情、TG 内回复（发件账号匹配被回复邮件收件域名，走现有 Resend
  链路）。本 fork 无回收站，/deleted 列出 is_del 已删除邮件供查看、无恢复。
- 安全：webhook 校验 x-telegram-bot-api-secret-token（setWebhook 时生成
  secret 存 setting.tg_webhook_secret，前端只显示掩码）；非绑定 chat id
  静默忽略不泄露；管理接口在 /setting/tg* 下走登录 + setting 权限
  （不可放 /telegram 前缀，该前缀在 security exclude 内）。
- 系统设置 TG 弹窗新增：三类推送开关、自动探测 Chat ID（getUpdates，
  需在安装 webhook 前；也可手动填）、发测试消息、群发公告、安装/卸载
  命令 webhook 与状态显示（bot 用户名、webhook 状态、最近错误）。

## 红尘云邮整合第 5 批（清理合并，2026-12-23）

整合来源同第 1 批（kxx4988/cloud-mail-hongchen，MIT），垃圾超期删除与自动清理
合并为一套分范围逻辑，不保留两套清理：

- 四个范围分别开关/保留天数/排除地址：已发送（默认 365 天）、收件箱
  （默认 365 天，不含归档/自定义文件夹）、垃圾箱（默认 30 天）、无人收件
  （默认 30 天）；全部默认关闭，管理员在系统设置「邮件设置 → 自动清理」
  手动开启，保存开启项前有破坏性二次确认。
- setting 新增 clean_*_enabled/days/exclude 共 12 列 + clean_migrated，
  forkDB() 幂等迁移，SETTING_VERSION 302；旧 auto_clean_days/
  auto_clean_exclude 一次性迁移到四范围（原开启配置不丢失，原关闭保持全关），
  保存新配置后旧字段清零。
- 清理在现有每小时 cron 执行（双 cron 不变，稍后提醒 5 分钟唤醒不受影响），
  分批物理删除并复用 physicsDelete 清理附件 R2 对象、星标与标签关联。
- 安全边界：星标邮件、稍后提醒中的邮件永不清理；排除地址命中发件地址、
  投递地址、recipient/cc/bcc 任一地址或旧版排除用户主邮箱时永不清理；
  软删除（is_del=1）与保存中（status=6）记录不进入清理候选。

## 列表预览改版（2026-12-23，Jeremy 截图反馈）

中间栏邮件列表行去除发件人/收件人名称行，只保留标题（主题）+ 内容简要
两行：头像保留且不与文字重叠，时间右上角，未读以加粗 + 圆点区分；
来源徽标/账号/所属信息/验证码胶囊/标签/稍后提醒芯片进简要行，安全盾标
与星标在标题行尾，均不挤压主题。所有列表（收件/发件/草稿/星标/归档/
垃圾/稍后提醒/文件夹/标签/全部邮件/无人收件/全局搜索）统一行高 64px，
虚拟列表 itemHeight 同步固定，骨架屏同步两行。修复窄中间栏下名称行、
主题行、徽标互相重叠错位的问题。

## 红尘云邮整合第 6 批（回收站，2026-12-23）+ 两处 UI 修复

整合来源同第 1 批（kxx4988/cloud-mail-hongchen，MIT），模型选与现有冲突
最小方案：复用既有 `is_del=1` 软删语义即回收站，新增
`email.deleted_at`（进回收站时间，epoch 毫秒）、`prev_folder`、
`prev_custom_folder_id` 与 `setting.recycle_days`（默认 30，系统设置
「邮件设置 → 自动清理」弹窗内可改），forkDB() 幂等迁移，SETTING_VERSION
303。存量已软删邮件回填删除时间为升级时刻，避免上线即被超期清理；
保存中（status=6）中间态不进回收站，completeReceiveAll 同步清 is_del。

- 删除（列表/阅读区/右键/收信规则 delete 动作）进回收站并记录原文件夹；
  同步删除（syncDelete）开启时仍按原语义直接物理删，不进回收站。
- 导航「垃圾箱」后新增「回收站」：剩余保留时间徽标、恢复回原文件夹
  （原自定义文件夹已删回落收件箱）、彻底删除与清空（二次确认，物理删
  含附件）、阅读区恢复/彻底删除按钮。仅本人回收站可操作。
- 所有列表/全部邮件/无人收件/全局搜索/星标/统计默认排除回收站；
  第 5 批四范围清理只处理 is_del=0，不重复处理回收站。
- cron 每小时超期物理删回收站邮件；回收站规则优先于星标保护，
  星标邮件进回收站后超期同样删除。
- TG `/deleted` 改列回收站，详情新增「恢复到原文件夹」按钮。
- BUG 修复：无人收件（及归档/垃圾/稍后提醒/文件夹/标签/搜索/回收站）
  宽屏点击打不开阅读栏——三栏路由白名单 SPLIT_ROUTES 此前只有 4 个
  路由，补齐全部列表路由；无人邮件详情仍仅管理员 all-email:query 可见。
- BUG 修复：系统设置→用户列表→用户邮箱弹窗顶部新增行溢出——输入框
  flex 可收缩、域名下拉固定 140px、添加按钮不被压，弹窗 body 防横向溢出。

## 默认显示邮箱（2026-12-23）

`account.is_default` 列（forkDB() 幂等迁移）。系统设置→用户列表→用户邮箱
弹窗（含主邮箱行，主邮箱排最前且不可删）每行操作菜单「设为默认」，
当前默认行显示「默认」徽标且菜单禁用。左上角邮箱切换器全收模式显示
默认邮箱名，下拉中默认邮箱带徽标；默认全收语义不变（仍收全部域名），
手动切换单账号只是临时查看、不改变默认设置。写信默认发件人跟随默认
邮箱（手动切换到单账号时跟随当前账号，回复/转发仍自动匹配原域名）。
默认邮箱被删除时自动回落主邮箱，否则第一个正常账号。本人只能设自己
账号下的邮箱；超级管理员在用户列表操作他人时为该用户设默认。

## 五项 UI 调整（2026-12-23，Jeremy 截图反馈）

- LOGO 现代化：新增 `components/logo` 扁平几何信封 SVG（圆角方块 +
  主题色渐变 `--el-color-primary` → `--cm-logo-end`，五主题各配尾色，
  深色可读），站点标题文字保留后台设置；favicon 改 `/mail.svg` +
  `/mail.png`，PWA 图标 `mail-pwa.png` 同步新图。
- 邮箱下拉置顶修复：根因是旧 `setAsTop` 把主邮箱 sort 设最高、目标
  次之，目标永远排不到第一。新增 `account.pinned` 列（forkDB 幂等
  迁移）：置顶排最前（多置顶最近置顶在前）、再点取消恢复默认顺序，
  前端立即重排 + 已置顶实心高亮，与默认徽标共存。
- 搜索整合：取消导航邮箱切换器下方跨账号搜索框；邮件列表顶部搜索
  面板新增首选项「跨账号全部」（默认），回车进 /search 跨账号搜
  主题/发件人/地址/正文并标注来源账号；其余类型仍过滤当前列表。
- 顶部搜索补齐：草稿箱（本地草稿过滤）、星标件（后端 star list 新增
  搜索参数）、已归档、垃圾箱、回收站、稍后看、文件夹、标签、
  无人收件（all-email 过滤新增正文/收件地址）、搜索结果页均显示
  顶部搜索框；联系人页顶部搜索联系人（移除页内重复搜索框）。
  全部邮件保留管理员全站搜索语义。
- 导航顺序与改名：主列表 全部邮件/收件箱/发件箱/草稿箱/星标件
  （原星标箱）/稍后看（原稍后提醒）/已归档/联系人/垃圾箱/回收站；
  文件夹/标签区居中不变；管理组 无人收件/收信规则/邮件分析/
  个人设置/邮箱设置（原系统设置）。路由与权限可见性不变。

## 批次 A：IMAP/SMTP 主程序 + 网关同步（2026-12-23）

主程序侧对接 kxx4988/cloud-mail-imap 网关（MIT，应用密码服务移植自
kxx4988/cloud-mail-hongchen 并收紧）。**网关尚未部署、网关域名未配置**：
`setting.imap_gateway_domain` 为空时个人设置明确显示第三方客户端不可用，
网页端收发完全不受影响；Jeremy 后期自行在 VPS 部署网关后填域名即可。

- 数据模型：新表 `imap_password`（PBKDF2-SHA256 10 万次哈希、备注、
  `expire_time` 有效期、最近使用时间、停用/软删）+ setting 网关/心跳 7 列
  （`imap_gateway_domain`、`imap_hb_key/time/first_time/version/cert_days/domain`），
  forkDB() 幂等迁移，SETTING_VERSION 304。部署前已备份 D1 到
  `backups/d1-before-imap-20261223.sql`（本地不提交）。
- 应用密码：个人设置「第三方客户端」卡片生成/重新生成/停用（吊销）/启用/
  删除/改备注，每邮箱上限 5 个，16 位明文只显示一次；使用说明弹窗含
  IMAP 993 / SMTP 2465、完整邮箱用户名、服务器地址（取邮箱设置网关域名，
  未配置时按 `imap.<邮箱域名>` 推断并标注）。未配置/未在线均有明确提示，
  在线时显示网关版本、证书剩余天数、最近心跳。
- 网关对接：系统设置→邮箱设置「IMAP/SMTP 网关」保存网关域名、显示心跳
  状态（在线判定为 2 小时内有心跳）、生成带 `--hb-url/--hb-key` 的
  install.sh 一条命令；`POST /api/imap/heartbeat` 凭心跳密钥自校验落库
  （直读 D1，避免 KV 缓存传播延迟）。心跳密钥不经 `setting/query` 下发
  （掩码），仅管理员 `GET /setting/imapGateway`（setting:query 权限）可见，
  `setting/set` 服务端剥离心跳字段防整包回传覆盖。
- 鉴权收紧（不照搬红尘无路径限定）：`POST /api/imap/auth` 完整邮箱 +
  应用密码换 1 小时 `scope='imap'` token（IP 失败限流 15 分钟 10 次）；
  security.js 对 imap token 做方法+路径最小集白名单——仅网关实际调用的
  `GET /email/list|detail`、`PUT /email/read`、`DELETE /email/delete`、
  `POST /email/spam|send`、`POST /star/add`、`DELETE /star/cancel`、
  `GET /star/list`、`GET /oss/*`，其余（账号/设置/用户管理/应用密码管理）
  一律 403；且逐请求校验应用密码仍生效，停用/删除/过期即时失效。
  列表/发信/详情/垃圾/已读/删除/星标另限绑定账号，不能跨账号。
- 文件夹映射：网关 list 参数兼容——INBOX `{type:0}`=收件箱 folder=0
  （稍后看邮件在 IMAP 中显示，网页仍隐藏）、Sent `{type:1}`=已发送、
  Trash `{deleted:1}`=回收站 is_del=1（只限绑定账号）、Junk `{spam:1}`=
  垃圾箱 folder=2；补 `GET /email/detail`（`deleted=1` 可取回收站详情，
  含 attList，归属校验不变）与 `POST /email/spam`（spam=1 进垃圾箱、
  0 回收件箱）；`/email/read` 兼容网关 `unread:1/0` 双向已读语义。
  归档/自定义文件夹邮件不在 IMAP 四文件夹内；每文件夹客户端最多最近
  250 封（网关 50/页 × 5 页上限），使用说明已注明。
- 网关已 monorepo 并入本仓 `gateway/`（subtree 保留历史，旧仓 fuofox/cloud-mail-imap 归档）；安装命令指向 `gateway/install.sh`
  （未改网关核心代码），README 顶部加驰骋邮箱对接说明：主程序地址填法、
  应用密码生成位置、`imap.ciceng.org` 灰云 A 记录、端口 80/993/2465、
  install.sh 一条命令、后期 Jeremy 自行部署 VPS。
- 验证（2026-12-23 已部署）：9 个 `mail.*` 入口均 200；管理员登录、
  应用密码生成/换 token、四文件夹 list、detail、spam/read/delete 空操作、
  错误密码 401、10 类越权路径全部 403、心跳错密钥 401/对密钥 200 后
  状态在线、停用后已签发 token 立即 401；测试应用密码与心跳状态已清理，
  恢复未配置网关（域名空、未在线）。

## 批次 B：Telegram 用户级绑定（2026-12-23）

每用户在个人设置绑定自己的 bot（参考 kxx4988/cloud-mail-hongchen notify_bind，MIT，
适配重写），与第 4 批管理员站点 bot 共存；未绑定用户零影响，token 只填个人设置页。

- 数据模型：新表 `notify_bind`（每用户一条，`user_id+channel` 与 `channel+target`
  双唯一索引），forkDB() 幂等迁移，SETTING_VERSION 305；部署前已备份 D1 到
  `backups/d1-before-tg-user-20261223.sql`（本地不提交）。bot token AES-GCM 加密
  入库（PBKDF2 密钥由 jwt_secret 派生），接口永不返回明文、只显示掩码
  （`123456789:AA******`）；jwt_secret 变更后旧 token 无法解密，需重新保存绑定。
- 红尘 `notify_follow`（关注站点 bot 名单）**不做**：绑定校验改用用户自己 bot
  发测试消息证明 token/chat 对得上，不依赖管理员 bot 是否配置；管理员群发已有
  tg_chat_id 名单。禁止绑定站点 bot 的 token；同一 token/chat 不能被两个用户绑；
  只支持私聊（群/频道负数 chat id 拒绝，避免验证码暴露给群成员）。
- 个人设置「Telegram 通知（我的机器人）」卡片：填 token/chat id、自动探测
  chat id（getUpdates，需先给 bot 发消息、且在安装 webhook 前；探测只回填，
  保存时再用测试消息硬校验）、发测试消息、启用/普通/垃圾三开关（已绑定即时
  保存）、安装/卸载查询命令 webhook（已有第三方 webhook 时 409 弹覆盖确认）、
  解绑（删 webhook + 清 token 整行删除）。保存时换 token/chat 若已装命令，
  自动拆旧 webhook 并提示重装。
- 命令集与管理员层一致（/start /inbox /sent /star /spam /deleted /more
  /webmail /cancel、inline 翻页、详情、回收站恢复、TG 内回复走 Resend 匹配
  发件域名），共用同一套逻辑靠 ctx 定作用域：用户 bot 所有查询/详情/恢复/回复
  强制 `email.user_id = 绑定用户`，非本人邮件一律「不存在」；无 /noone
  （回复无权限说明）；**管理员本人绑定用户 bot 时同样只查自己账号**，全站
  查询走管理员 bot。webhook `POST /api/telegram/userWebhook/:bindId`，secret
  由 jwt_secret+bindId+token 派生（不入库），无/错 secret、未安装一律 403，
  非绑定 chat 静默忽略；命令菜单只设在绑定 chat 会话。
- 推送与去重：触发点与管理员层一致（收信规则执行后，规则删除不推，垃圾按
  各自开关，普通/垃圾开关管理员与用户独立）；同一封邮件管理员 bot 已成功
  推送的 chat，用户绑定同 chat 时跳过只推一次（即使不同 bot）；管理员开关
  关或推送失败时用户推送照常。连续 3 次确定性失效（401/403/chat not found
  等，临时故障不计数）自动停用，个人设置显示原因与时间，重新保存/启用清零。
- 接口 `/notify/*`（mine/save/switches/detect/test/cmd/install/cmd/uninstall/
  delete）登录即可，userId 一律取登录态、不接受 bindId/userId 参数，不能改
  他人绑定；imap token 白名单不含此路径。
- 验证（2026-12-23 已部署）：9 个 `mail.*` 入口均 200；管理员/用户 webhook
  无 secret 与错 secret 均 403；未登录 /notify/* 返回 401；管理员登录后
  mine=null、假绑定行测掩码下发无 token 字段、switches 带他人 userId 参数
  只改自己行、正确 secret+非绑定 chat 静默 200、绑定 chat /noone 与 /inbox
  200、坏 token 格式拒绝，测试行已清理（notify_bind 回到 0 行）；
  email/list、setting/tgStatus、imap/status 回归 200。**未实测真实 bot
  绑定**：需 Jeremy 在 @BotFather 建 bot 后按卡片步骤填 token 绑定。

## 批次 C：发信渠道聚合 Resend / Plunk / AhaSend（2026-12-23）

参考 kxx4988/cloud-mail-hongchen providers/（MIT）适配重写，未照搬其明文 token
存储。**聚合默认关闭、Plunk/AhaSend 未配置**：关闭时发信保持原有 Resend 直连
路径完全不变（仅 token 来源改为加密存储解密），未配置新渠道的域名零影响；
TG 回复与 IMAP SMTP 提交都走同一 `emailService.send`，聚合开启后自动同链路。

- 数据模型：`setting.providers`（JSON：每域名 order 优先级 + 三渠道
  enabled/dailyCap/monthlyCap/accountId/apiKeyEnc/apiKeyMask + webhooks secret）
  与 `setting.aggregation_enabled`（默认 0）；`email.send_provider`
  （resend/plunk/ahasend/cloudflare/internal，旧记录为空，
  `resend_email_id` 存实际渠道邮件 id）；`provider_send_log` 记录每次聚合/测试
  尝试（成功/失败/跳过与原因）。forkDB() 幂等迁移，SETTING_VERSION 306；
  部署前已备份 D1 到 `backups/d1-before-providers-20261223.sql`（本地不提交）。
- Key 存储：全部渠道 API Key 与 webhook secret AES-GCM 加密入库（PBKDF2 密钥
  由 jwt_secret 派生，与批次 B TG 绑定同做法、盐隔离）；接口永不下发明文/密文，
  只显示掩码。旧 `resend_tokens` 明文在迁移时加密搬入 providers 并清空明文列
  （生产 3 个域名 ciceng.org/.com/.net 已迁移，解密后经 Resend API 验证为
  有效的发送专用 Key）；旧 `setting/set` 的 resendTokens 字段兼容处理
  （掩码忽略/空值删/明文加密写入）。jwt_secret 变更后旧 Key 无法解密，
  需在设置页重新填写。
- 配置 UI：邮箱设置 → 邮件设置 →「发信渠道」弹窗：聚合总开关、按域名选渠道
  启用与优先级顺序（上下移）、各渠道 API Key（密码框、掩码占位、留空不改、
  可清除）、AhaSend Account ID、每日/每月上限（0=不限，默认 Resend 100/3000、
  Plunk/AhaSend 0/1000）、今日/本月已用、每渠道测试发信（直连发真实测试信、
  消耗额度）、webhook 地址与 secret、最近发信尝试日志。接口
  `GET /setting/providers`（setting:query）、`PUT /setting/providerSave` 与
  `POST /setting/providerTest`（setting:set）。
- 额度口径：**本地计数**——本站已发送记录收件人数（recipient+cc+bcc，UTC
  日/月，旧记录按 Resend 计）+ 测试发信成功数；不含渠道后台其他用途用量，
  上限是本地阈值、按域名分别计（同一 Key 多域名共用时需自行分摊上限）。
  聚合时达到上限的渠道自动跳过并记日志。
- 发信链路：聚合开启且域名有已启用已配置渠道才走聚合（覆盖 Cloudflare
  Email 绑定顺序；站内信仍本地投递）。按优先级逐渠道尝试，失败/额度满/
  不支持自动降级下一渠道并记 `provider_send_log`；全部失败汇总各渠道错误
  返回。分开发送逐收件人降级（上限 100）。发件箱列表与详情显示实际渠道徽标。
  渠道差异（按官方 API 核对）：Plunk `POST next-api.useplunk.com/v1/send`、
  from 为 {name,email}、body 为 HTML（纯文本自动生成）、附件
  {filename,content,contentType,contentId}、**不支持 cc/bcc**（带抄送时跳过
  Plunk 降级，绝不静默丢弃）；AhaSend `POST api.ahasend.com/v2/accounts/
  {accountId}/messages` 每收件人一封、带 cc/bcc 走 `/messages/conversation`、
  附件 {file_name,content_type,data,base64:true,content_id}、部分收件人失败
  按成功部分落记录并记日志（conversation 各副本 id 不同，发件记录存首个副本
  id，其余副本 webhook 状态不回写）；Resend 与直连同口径。
- Webhook 状态回调：`POST /api/webhooks`（旧 Resend 地址不变）、
  `/api/webhooks/plunk`、`/api/webhooks/ahasend`，按渠道+邮件 id 回写
  送达/退信/投诉/延迟/失败，终态不被中间态覆盖，未知 id 返回 200 防熔断。
  验签：Resend Svix 签名——在弹窗填 signing secret（whsec_…，多账号逗号
  分隔）后强制验签，**未填保持旧行为不验签**（兼容现有 webhook 配置）；
  Plunk 官方无签名，用工作流 Webhook 步骤自设 secret 头
  （Authorization: Bearer <secret>）校验，未配置 secret 一律 401；
  AhaSend Standard Webhooks HMAC（完整 aha-whsec-… secret 作密钥），
  未配置一律 401。
- Jeremy 后续配置：自行注册 Plunk/AhaSend 后，在各渠道后台添加并验证发信
  域名（按其指引添加 DKIM/SPF 等 DNS 记录，注意不要与现有 Resend 的
  DKIM selector 冲突、SPF 需合并 include 而非多条 TXT），创建 API Key
  （Plunk 用 secret key sk_*；AhaSend 还需 Account ID），填入「发信渠道」
  弹窗对应域名，保存后先用测试发信验证，再开启聚合总开关并调整优先级。
  Webhook 按弹窗地址到各渠道后台配置并回填 secret。
- 验证（2026-12-23 已部署）：9 个 `mail.*` 入口均 200；迁移后
  aggregation_enabled=0、resend_tokens 已清空、3 域名 Resend Key 加密且
  解密验证有效；未登录 providers 接口 401（业务码）、管理员登录后
  providers/setting/query 均无明文与密文下发、保存配置往返后 Key 保留；
  Plunk/AhaSend webhook 无 secret 401、Resend 未知 id 200、TG webhook
  无 secret 403、email/list 与 tgStatus/imap/status 回归 200；
  模拟测试 `mail-worker/test/providers-check.mjs`（假 Key + mock fetch）
  覆盖加密、候选顺序、三适配器表单/部分失败、聚合 401 降级与日志、
  三渠道 webhook 验签，全部通过。**未做生产真实发信测试**（聚合关闭、
  新渠道未配置），真实 Plunk/AhaSend 发送需 Jeremy 注册填 Key 后用
  测试发信按钮验证。

## 登录页美化（2026-12-23）

参考 Jeremy 提供的现代登录页视觉手法（居中卡片/留白/柔和渐变/毛玻璃/大圆角），
原创实现，未复制任何第三方品牌、文案、素材或代码；只改
`mail-vue/src/views/login/index.vue` 模板结构与样式，登录/注册/OAuth/绑定/
Turnstile/注册码逻辑与接口零改动：

- 布局：原右侧整高面板 + 云朵动画改为居中毛玻璃卡片（圆角 26px、模糊+饱和、
  柔和多层阴影、入场淡入上浮，`prefers-reduced-motion` 关闭动画）；背景为
  主题渐变 + 主题主色/LOGO 尾色三团柔和光晕。后台自定义背景图仍生效
  （全屏铺满 + 底部渐暗，修复原背景 div 无尺寸不显示的问题），卡片透明度
  仍由后台 `loginOpacity` 控制。
- 品牌区：新扁平 LOGO 64px 居中 prominent 展示（主题渐变 + 投影），站点标题
  取后台设置（未设置回落「驰骋邮箱」），副标题文案不变。
- 表单：输入框高 48px、圆角 14px、聚焦主题色描边 + 光环；域名后缀段同圆角
  衔接；主按钮主题渐变（主色 → `--cm-logo-end`）+ 投影 + hover 上浮；
  OAuth 按钮描边卡片式；注册/登录切换链接居中、主题色加粗；OAuth 绑定弹窗
  同步圆角与渐变按钮。
- 主题切换：登录页右上角新增毛玻璃胶囊下拉，可选跟随系统 + 5 套主题
  （复用 `uiStore.setTheme`，持久化与登录后一致）；全部颜色走主题变量，
  深色 Pro 下卡片/输入框/按钮可读。
- 移动端：卡片自适应宽度、内边距收紧、LOGO 56px，主题胶囊不遮挡卡片
  （页面顶部预留间距）。
- 验证（2026-12-23 已部署）：9 个 `mail.*` 入口与 `/login` 均 200，
  线上登录页 CSS 含新样式；未在 Jeremy 浏览器实测视觉效果。

## 纸面 Editorial / Obsidian 主题（2026-12-23）

参考 [ashvvvvv/prism-mail](https://github.com/ashvvvvv/prism-mail)（MIT）的
Editorial 纸面刊物风与 Obsidian 深色设计手法引入第 6、7 套主题，只借鉴
配色/排版/组件手法，未复制其品牌、文案、素材或代码：

- **纸面 Editorial**（`editorial`）：米纸底 `#F5F2EB`、朱红 `#C84B31` 强调、
  墨色写信按钮、衬线标题（系统衬线栈 Georgia/宋体，不引外部字体）、
  细边框与刊物分隔线。
- **Obsidian**（`obsidian`）：近黑底 `#0E0E11`、绿色 `#3ECF8E` 强调
  （与深色 Pro 紫色区分）、细分割线、弹窗毛玻璃。
- 两主题共同元素（作用域限定，不影响原 5 主题）：列表顶栏刊头
  （日期星期 + 封数）、阅读区元信息表格化、CODE 验证码芯片与
  `#标签` 芯片样式、写信/回复/转发按钮快捷键角标 C/R/F
  （仅样式预留，未绑全局快捷键）。
- 跟随系统映射不变（浅色 Linear、深色 深色 Pro）；登录页随主题变量适配。
- 切换路径：邮箱设置 → 外观设置 → 主题样式，或登录页右上角主题下拉。

## 三主题浅/深双版（2026-12-23）

纸面 Editorial、Obsidian、Notion 暖纸补齐深色/浅色对应版本，
主题卡片每主题拆浅/深两张相邻排列（共 11 卡含跟随系统），
登录页主题下拉同步；原主题 id 不变，已选用户升级不重置；
跟随系统映射不变（浅色 Linear、深色 深色 Pro）；
导航深色快捷切换在同家族浅/深间互切。

- **纸面 Editorial 浅色**（`editorial`，原）/ **深色**（`editorial-dark`）：
  深墨纸底 `#171512`、朱红提亮 `#E0704F`、衬线标题与刊头/芯片/
  元信息表格适配深色，LOGO 渐变尾色暖橙。
- **Obsidian 浅色**（`obsidian-light`）/ **深色**（`obsidian`，原）：
  浅灰白底 `#F4F4F6`、绿色强调 `#12A150`、细分割线，
  刊头/芯片/元信息表格适配浅色。
- **Notion 暖纸浅色**（`notion`，原）/ **深色**（`notion-dark`）：
  暖深灰底 `#191919`、橙色强调 `#E8912D`、墨色写信按钮反转为浅底。
- 全部变量层实现（themes.css + themes.js 元数据），全界面
  （导航/列表/阅读/写信/设置/弹窗/登录页）随变量适配。
- 验证（2026-12-23 已部署）：9 个 `mail.*` 入口全部 200，
  线上 CSS 含三套新主题；未在 Jeremy 浏览器实测视觉。

## AI 能力第一批：MCP + 验证链接 + AI 摘要（2026-12-23）

借鉴 ashvvvvv/prism-mail（MIT）的 MCP 工具集、细粒度策略、防注入框定与
验证链接判定思路，原创实现。部署前已备份 D1 到
`backups/d1-before-ai-mcp-20261223.sql`（本地不提交）；forkDB() 纯新增迁移
（`mcp_api_key`、`mail_draft` 两表，`email.verify_link/ai_summary/ai_summary_time`
列，`setting.ai_summary_enabled` 默认 1），SETTING_VERSION 307。
**未生成 MCP Key 时零影响。**

- **MCP Server**：`POST /mcp`（`/api/mcp` 同）Streamable HTTP 无状态 JSON-RPC
  （initialize/ping/tools/list/tools/call，通知回 202，支持批量）。
  `wrangler.toml` 的 `run_worker_first` 需含 `"/mcp"`（示例配置已同步）。
  鉴权 `Authorization: Bearer cm_mcp_<prefix>_<secret>`（或 X-API-Key）：
  secret 只存 PBKDF2 哈希、掩码显示、明文只在生成时返回一次；每用户上限 10 个，
  可设有效期、停用（吊销即时生效）/删除；每 Key 限流 120 次/分钟。
  策略默认只读，`allow_triage`（可整理）/`allow_draft`（可建草稿）分别开关，
  tools/list 按策略过滤、调用时强制校验。工具：`list_accounts`、`wait_for_code`
  （服务端轮询等验证码/验证链接，超时上限 55 秒）、`search_emails`、
  `list_recent_emails`、`read_email`，策略开启后另有 `triage_emails`
  （标已读/未读/归档/垃圾/收件箱，不能删不能发）、`create_draft`
  （服务端草稿，不直接发送）。全部工具强制 `user_id` 归属，只能访问自己的账号；
  返回邮件内容经不可见字符剥离、隐藏元素移除清洗，正文以随机 nonce 边界
  框定为不可信数据并附声明，防 Prompt Injection。
  个人设置「AI 与 MCP」卡片：端点 URL、生成/停用/删除 Key、策略开关、
  Claude Code / Cursor 配置示例与接入说明。Key 只在设置页生成，不进聊天。
- **服务端草稿**：`mail_draft` 表承接 MCP `create_draft`，网页草稿箱与本地
  IndexedDB 草稿合并显示（带「AI 草稿」标签），打开审阅、关闭回写服务端、
  发送成功后自动删除；本地草稿行为不变。
- **验证链接提取**：收信时规则打分提取 Magic Link/确认/激活/重置链接存
  `email.verify_link`（URL 关键词+token 参数+锚文本+主题上下文，退订/隐私/
  条款强排除，阈值达标才存，不耗 AI 额度）；阅读区链接卡片一键复制/打开
  （与验证码卡并列），列表芯片提示；旧邮件列表阶段与打开阅读时即时提取兜底。
- **AI 摘要**：阅读区「AI 摘要」按钮手动触发，Workers AI
  `@cf/zai-org/glm-4.7-flash`（env `ai_summary_model` 可覆盖，与验证码小模型
  分开）生成中文摘要+关键信息/金额/日期/待办/链接/建议回复要点，正文截断
  12000 字并标注，结果缓存到 `email.ai_summary` 避免重复调用，可重新生成；
  失败降级提示不影响阅读。邮箱设置 → 安全登录 → Workers AI 可开关
  （`ai_summary_enabled`，默认开，手动触发不自动跑，成本在免费额度内）。
- 验证（2026-12-23 已部署，Worker Version `a8a5a02d`）：9 个 `mail.*` 入口
  全部 200、双 cron 在；未授权 MCP 401、管理接口未登录 401；临时只读 Key
  实测 initialize/通知 202/tools/list 仅只读 5 工具、list_accounts/
  list_recent/read_email（正文不可信框定）、wait_for_code 轮询语义、
  triage/create_draft 策略拒绝、越权读拒绝；开策略后 tools/list 增 2 工具、
  create_draft 落库并在草稿列表可见、删除干净；停用后立即 401；
  AI 摘要真实生成 200 且二次命中缓存。临时 Key 与测试草稿已清理，不留后门。

## 登录页分栏改版（2026-12-23）

借鉴现代分栏登录页视觉手法（Jeremy 提供参考站，只借鉴手法，
未复制其品牌/文案/素材），原创实现，只改
`mail-vue/src/views/login/index.vue` 模板结构与样式 + i18n 文案，
登录/注册/OAuth/Turnstile/注册码/主题切换逻辑与接口零改动：

- 全屏左右分栏（左约 51% 品牌区 / 右约 49% 表单区，发丝线分隔）：
  左栏主题色微染纸面底 + 细密低对比圆点阵列（坐标纸感），右栏纯净底；
  去卡片化——表单直接排在背景上，无边框无投影无毛玻璃，无动画。
- 左上小 LOGO + 品牌字；左栏中下部强调色短横线 + 品牌大标题
  （站点标题取后台设置）+ 两行灰色说明；左栏底部发丝线 +
  等宽字体小号域名/技术署名。后台自定义背景图改为左栏淡化铺底。
- 右栏表单列宽 340px 居中偏下：标题 + 灰色辅助说明，小标签在上、
  40px 输入框 6px 小圆角浅灰边框、聚焦边框变深；主按钮等宽近黑
  实心白字 + 小右箭头，无渐变无投影；OAuth 入口在发丝线下描边排布；
  注册/登录入口发丝线下两端对齐。右上角无边框主题切换图标
  （11 主题下拉不变）。配色收敛走主题变量，强调色只做点缀，
  深色主题左右栏对应深色点阵/纯净底、按钮反转。
- 移动端（≤860px）折叠单栏：品牌区收为顶部小标题，表单全宽。
- 验证（2026-12-23 已部署，Worker Version `f3c90b77`）：前端构建成功，
  9 个 `mail.*` 入口 `/login` 全部 200，MCP 未授权仍 401；
  未在 Jeremy 浏览器实测视觉。

## AI/借鉴第二批：命令面板/快捷键 + 临时邮箱 + 附件提取（2026-12-23）

借鉴 ashvvvvv/prism-mail（MIT）的命令面板、临时邮箱 TTL、附件文本提取思路，原创实现。
部署前已备份 D1 到 `backups/d1-before-ai-batch2-20261223.sql`（本地不提交）；
forkDB() 纯新增迁移（`temp_mailbox`、`fork_setting` 两表，`attachments.extracted_text/extracted_at` 列），
SETTING_VERSION 308。**重要教训：setting 表已达 100 列上限，D1 ALTER 报
`too many columns`，后续新设置一律存 `fork_setting` 键值表，不要再给 setting 加列**
（本批临时邮箱开关/上限即存 fork_setting，setting-service refresh 合并、set 拦截写入）。

- **⌘K 命令面板 + 全局快捷键**：`components/command-palette` 全局挂载。
  ⌘K/Ctrl+K 打开面板：输入 ≥2 字跨账号搜邮件（结果回车打开阅读），命令含
  写信/回复/转发/归档、跳转各列表与文件夹/标签/设置、切换邮箱（全部收取/单账号）、
  切换 11 主题；↑↓ 选择、回车执行、esc 关闭。全局快捷键 C 写信、R 回复、F 转发、
  E 归档、j/k 上下封、/ 聚焦顶部搜索、? 快捷键帮助弹窗；输入框/写信编辑/弹窗打开时
  不触发（⌘K 除外）。按钮 C/R/F 角标与实际绑定一致。
- **临时邮箱 TTL**：个人设置「临时邮箱」卡片自助开通（选域名、随机/自定义前缀、
  1h/1d/7d/30d），到期自动停用（cron 每小时 + 列表/收信时懒过期），可提前停用/续期。
  有效期内收信进主人收件箱并自动打「临时」标签（不占正式账号名额）；过期/停用地址
  来信进无人收件（noRecipient 关闭时拒收，与未知地址一致）。历史地址保留 30 天
  防抢注（他人不可注册，主人可续期恢复；保留期过后可回收）。与正式账号地址冲突拒绝；
  非管理员受角色可用域名限制。管理员在邮箱设置 → 安全登录 → Workers AI 卡片可开关
  （默认开）与设每用户有效上限（默认 10，存 fork_setting）。
  接口 `/temp-mail/list|add|disable|renew` 登录即可、userId 取登录态。
- **附件文本提取**：阅读区附件行新增提取按钮，弹窗显示文本可复制，结果缓存
  `attachments.extracted_text`。文本类（txt/md/csv/json/log 等，含 GBK 兜底）直接解码；
  PDF 基础提取（FlateDecode 流解压 + Tj/TJ 文本算子，扫描版无文本层会明确报错）；
  图片走 Workers AI 视觉模型 OCR（`env.ai_ocr_model` 可覆盖，失败明确报错降级）。
  上限 5MB / 6 万字防超时。提取后重新生成 AI 摘要会包含附件文本要点
  （未提取不自动跑，避免额外成本）。接口 `POST /email/attText` 仅本人附件（管理员可提取全部）。
- **删除即时移除修复**（同批）：删除/右键删/批量删改为乐观更新——确认后立即从各列表
  移除并关闭阅读栏，请求失败广播刷新恢复；`emailStore.markDeleted` 带时间戳确保
  相同 ids 也触发 watcher，列表移除改为倒序 splice + 总数同步 + 清详情缓存。
- 验证（2026-12-23 已部署）：9 个 `mail.*` 入口全部 200、双 cron 在；
  websiteConfig 正常（含 tempMailEnabled/tempMailMax）；未登录 temp-mail/attText 401；
  管理员登录实测临时邮箱开通/停用/续期/再停用全流程、垃圾箱/回收站/收件箱列表 200；
  造 txt/PDF 测试附件实测提取 200（中文文本、PDF 文本层）、二次命中缓存，测试数据已清理。
  图片 OCR 未实测（无现成图片附件，模型不可用时会明确报错）。
  未在 Jeremy 浏览器实测命令面板/快捷键视觉与交互。

## 个人设置整合（2026-12-23）

个人设置由平铺卡片改为分组结构（功能零删减、入口可达性不降、11 主题变量适配）：
顶部 sticky 锚点导航（账号与安全 / 通知 / AI 与客户端 / 临时邮箱 / 外观与偏好，
点击平滑滚动定位）；分组标题 + 分隔线合并卡片——账号与安全（账户与密码 + 存储容量）、
通知（Telegram 我的机器人）、AI 与客户端（AI 与 MCP + 第三方客户端应用密码）、
临时邮箱、外观与偏好（语言 + 主题样式 + 系统公告）。低频项折叠：
第三方客户端（网关未部署时默认收起，标题栏点击展开）、删除账户（危险区默认收起）。
整合前：9 张卡平铺无分组；整合后：5 个分组 + 危险区折叠。

## 个人设置整合重做（2026-12-23，效仿邮箱设置）

Jeremy 反馈锚点导航+长页平铺没做好，个人设置改为与邮箱设置一致的布局与交互：
左侧二级导航（同 class/宽度/选中态/间距，分组标题 + 子项）+ 右侧只显示选中项
（settings-card）+ 顶部搜索跳转高亮（同邮箱设置逻辑）；去掉锚点导航与折叠长页。
导航结构：账号与安全（账户与密码 / 存储容量 / 删除账户，删除按 my:delete 权限显隐）、
通知（Telegram 机器人）、AI 与客户端（AI 与 MCP / 第三方客户端）、
临时邮箱（我的临时邮箱）、外观与偏好（语言 / 主题样式 / 系统公告）。
支持 /settings?group=<子项> 直达；窄屏（≤820px）二级导航横向滚动，搜索框全宽；
11 主题走变量适配；功能零删减，后端 API 未改。

## 右键菜单/阅读栏工具栏功能缺失修复（2026-12-23）

Jeremy 截图反馈：全部邮件页右键菜单只有搜索用户/搜索邮箱/搜索发件人/删除，
阅读栏只有复制/标已读/标未读/删除/全屏/关闭，星标/归档/稍后看等无法使用。

根因：动作显隐按列表类型白名单裁剪 + 全部邮件/无人收件打开阅读时写死
`showStar/showReply=false`、`delType=physics`，阅读栏整理动作又以
`delType==='logic'` 为门槛；搜索/星标/发件等列表同样被白名单漏掉，
草稿箱右键直接 return。全部邮件接口还不返回 `isStar`，星标状态不准。

修复：菜单与阅读栏统一按「是否本人邮件 + 收发类型 + 所在文件夹/来源」显隐，
不再按列表类型裁剪。本人邮件（收件/发件/星标/稍后/归档/垃圾/文件夹/标签/
搜索/全部邮件中的本人邮件）右键菜单完整：打开/回复/转发/星标/标已读/标未读/
稍后看/归档/移回收件箱/移入垃圾箱/移到文件夹/标签（无文件夹/标签时显示禁用
占位）/屏蔽发件人（垃圾语境）/删除，全部邮件保留搜索用户/邮箱/发件人；
回收站为打开/恢复/彻底删除，草稿箱为打开编辑/删除。全部邮件中的他人邮件与
无人收件只给权限内动作（打开/回复/转发/屏蔽/搜索/删除），后端归属校验不变。
阅读栏恢复既定顺序：复制邮箱/标已读/标未读（+复制验证码）| 删除/星标/稍后看/
归档/移回收件箱/移入垃圾箱/移到文件夹/标签 | 全屏/关闭 | 回复/转发，
hover tooltip；跨文件夹来源（全部邮件/搜索/星标/标签）移动后保留阅读与列表行，
文件夹专属来源移出列表并关闭。批量工具栏同步补齐搜索/星标/发件（标签）。
后端 `allList/allEmailLatest` 附加当前用户 `isStar`。回复已发邮件改为回原收件人。
删除乐观更新保持。验证：构建成功、部署 Worker Version `0fee2204`、
9 个 mail.* 入口全部 200、双 cron 在、未登录接口 401、websiteConfig 正常；
管理员 API 登录返回 403（未重试凭据），动作接口沿用既有归属校验实现，
未在 Jeremy 浏览器实测视觉与点击。

## WebDAV 附件存储后端（2026-12-23）

Jeremy 决定保持 Cloudflare 现状（不做 Docker/NAS 迁移），附件保存新增 WebDAV
后端，与现有 R2/S3/KV 默认后端并列可选。**默认关闭、未配置零影响**，旧附件
不受影响；Jeremy 自行在邮箱设置填 WebDAV 地址/账号（坚果云用应用密码）。

- 配置：邮箱设置 → 对象存储 →「WebDAV 附件存储」：启用开关、附件后端选择
  （默认 R2/S3/KV / WebDAV）、服务器 URL、用户名、密码、根目录路径、
  允许内网地址开关（默认关）、测试连接（PROPFIND → MKCOL 根目录 →
  PUT 临时文件 → DELETE，逐步显示结果，可先测后存）。对象存储卡新增
  「附件存储后端」展示当前实际后端。
- 存储：配置存 `fork_setting` 键值表（setting 表 100 列触顶，不再加列）；
  密码 AES-GCM 加密入库（jwt_secret 派生），接口只回掩码、不进日志，
  jwt_secret 变更后需重新填写。`attachments` 新增
  `storage_backend`/`storage_path` 列（forkDB 幂等迁移，SETTING_VERSION 309，
  部署前已备份 D1 到 `backups/d1-before-webdav-20261223.sql` 本地不提交）。
- 写入：启用且选中 WebDAV 后，新附件（收信/发信/内嵌图）PUT 到 WebDAV，
  路径 `<根目录>/<域名>/<yyyy>/<mm>/<dd>/<邮件ID>/<hash>-<文件名>` 防冲突；
  写入失败或单附件超过约 95MB（Workers 请求体限制，不做分片）自动降级
  默认后端并标记 `webdav-fallback`，不丢附件。
- 读取/删除：下载/预览（/oss/*）、附件文本提取、内嵌图复用、物理删除
  均按记录后端路由；WebDAV 删除逐个 DELETE，默认后端保持批量删除；
  WebDAV 读不到时回退试默认后端。背景图等非附件对象仍走默认后端。
- 兼容：标准 WebDAV Basic Auth + MKCOL/PROPFIND，Nextcloud/群晖/Alist/
  坚果云均可（Nextcloud 填 `.../remote.php/dav/files/<用户>`，
  群晖填 WebDAV Server 端口地址，Alist 填 `.../dav/<挂载路径>`）。
- 安全：SSRF 防护拦截内网/保留/元数据地址与非 http(s) 协议，重定向只允许
  同主机；NAS 内网 WebDAV 需显式开启「允许内网地址」（有警告文案）。
  Workers 无法做 DNS 二次校验，域名指向内网无法完全防住，配置入口仅
  管理员（setting:query/set 权限）。
- 接口：`GET /setting/webdav`、`PUT /setting/webdavSave`、
  `POST /setting/webdavTest`。模拟测试 `mail-worker/test/webdav-check.mjs`
  （mock WebDAV 服务器）覆盖 SSRF、加密掩码、测试连接、路径组织、
  PUT/GET/DELETE、密码留空不覆盖，全部通过。
- 验证（2026-12-23 已部署，Worker Version `ba4ff4d5`）：9 个 mail.* 入口
  全部 200、双 cron 在、websiteConfig 正常、未登录 webdav 接口业务码 401、
  远程 D1 已确认 storage_backend/storage_path 列存在。未配置真实 WebDAV，
  真实写入需 Jeremy 填配置后用测试连接 + 发一封带附件邮件验收。

## OAuth 调整：去除 LinuxDo / GitHub 登录（2026-12-23）

Jeremy 决定去除 LinuxDo 与 GitHub 登录（Apple 登录评估后决定不做），保留 Google。

- 登录页：OAuth 入口只剩 Google（未启用时不显示）；授权跳转与回调处理
  删除 linuxdo/github 分支，旧 state=linuxdo/github 回调不再处理。
- 邮箱设置 → 安全登录：OAuth 配置项只剩 Google。
- 后端：`POST /oauth/linuxDo/login`、`POST /oauth/github/login` 路由与
  对应 service 方法删除（访问返回 404）；`websiteConfig` 与
  `setting/query` 不再下发 linuxdo/github 配置，`setting/set` 剥离
  相关字段防整包回写。forkDB 清空已存 linuxdo/github Client ID/Secret
  并置开关为禁用（SETTING_VERSION 310；setting 表列保留不删，避免迁移风险）。
- 已绑定 LinuxDo/GitHub 的用户：oauth 绑定记录保留，用户列表仍显示历史
  平台标签；账号密码登录不受影响，仅不能再用 LinuxDo/GitHub 快捷登录。
- Google 登录保留原逻辑（当前未启用，接口返回未启用提示）。
- 验证（2026-12-23 已部署，Worker Version `46ba0770`）：9 个 mail.* 入口
  /login 全部 200、双 cron 在；websiteConfig 只含 googleClientId/
  googleSwitch；linuxDo/github 登录接口 404；google 接口返回未启用。

## 去除文件夹 / 标签 / 全部邮件（2026-12-23）

Jeremy 邮件不多基本用不上，一应去除前端入口；**后端表与已有数据保留不删**
（mail_folder/mail_tag/email_tag 与 allList 接口保留，无人收件/搜索继续复用）。

- 文件夹/标签：导航文件夹/标签区（新建/重命名/删除）、列表右键与批量工具栏
  「移到文件夹/标签」、阅读栏文件夹/标签按钮、列表与阅读区标签胶囊、
  收信规则「移到文件夹/打标签」动作选项、命令面板文件夹/标签命令全部去除；
  /folders/:id、/tags/:id 重定向收件箱。规则保存时两动作强制清零，后端
  执行时跳过（存量规则数据保留）。**原自定义文件夹中的邮件归入收件箱视图
  兜底可见**（收件箱查询不再按 custom_folder_id 过滤，仅旧 API 显式传
  customFolderId 时过滤）；标签数据保留但不展示。
- 全部邮件：导航入口、/all-mail 路由页面、已收件/已发件 tabs、顶部
  all-email 搜索、右键搜索用户/邮箱/发件人、命令面板全部邮件命令去除；
  无人收件保留（独立入口，仍走 all-email:query 权限与 allList 接口）。
  默认落地页为收件箱（原已如此）。
- 验证（2026-12-23 已部署，Worker Version `28c95587`）：构建成功，
  9 个 mail.* 入口全部 200、双 cron 在、websiteConfig 正常；
  未在 Jeremy 浏览器实测视觉。

## 头像下拉整合（2026-12-23）

Jeremy 截图要求右上角头像下拉整合到左侧头像：去除顶栏右上角头像入口，
左侧导航用户区（头像 + 用户名 + chevron 下拉提示符）点击弹出原用户卡
（头像、用户名、主邮箱、角色、邮件发送/邮箱添加额度、退出），
`bottom-start` 对齐左侧用户区下方，宽度不超过视口；深色切换与设置图标
保留在用户区右侧不冲突；导航收起图标模式下隐藏用户名与 chevron，
点击头像同样弹出。11 主题走变量适配，后端 API 未改。

## LOGO 方案 B「驰」字几何（2026-12-23）

Jeremy 选定三方案预览中的 B「驰」字几何，统一替换全部 LOGO 位置：
导航栏与登录页共用 `components/logo`（左「驰」笔画走主题文字色、
右信封翻盖走 `--cm-logo-accent`，10 套主题各配强调色，跟随系统
解析为 Linear/深色 Pro，合计 11 卡适配）；刷新/加载屏改为同款
内联 SVG 描线动画（深色模式反转墨色、进度条改朱红系，旧蓝清除）；
favicon `mail.svg` 为加粗 B 并随浏览器深浅色切换；`mail.png`
（512）与 PWA/Apple 图标 `mail-pwa.png`（192）为墨色圆角底 +
纸白/朱红 B 小尺寸版。旧蓝渐变信封图标与 `--cm-logo-end` 已清除。

## 安全评估未知 + 阅读栏工具栏重复修复（2026-12-23）

Jeremy 截图：Gmail 邮件安全评估 SPF/DKIM/DMARC 全「未知」，且阅读栏
删除/星标/稍后/归档/垃圾图标重复两组。排查结论：该邮件 2026-12-22
19:40 收件，评估功能当晚 20:35 才部署（9015238），旧邮件 auth_* 为
unknown、risk_score 为 null 属预期，原始头未存无法回填；库中当时仅此
一封收件。修复：未评估邮件展开时不再显示三行「未知」，改为说明文案
（旧邮件无认证记录、不代表发件人有问题、新邮件自动评估）；收信解析
加固——按 Cloudflare 官方建议只信任 authserv-id=mx.cloudflare.net 的
Authentication-Results（防发件人伪造同名头混入 pass），无此头时取
首条 AR，再无则用 CF 的 ARC-Authentication-Results 兜底。阅读栏
模板中整组动作被重复渲染两遍，删除重复组恢复单组既定顺序。
验证：解析单测（CF 头三 pass、伪造 pass 在前仍取 CF fail、ARC 兜底、
无头未评估）全过；构建成功，9 个 mail.* 入口全部 200、双 cron 在。

## 用户头像（2026-12-23）

Jeremy 截图：左侧头像「萧」与下拉卡「A」（账号名 admin 首字母）不一致，
个人设置无头像设置入口。新增头像功能并全站统一：

- 入口：个人设置 → 账号与安全 → 账户与密码「头像」行：预览、上传、删除
  恢复默认。前端校验 PNG/JPG/WebP、≤512KB、宽高 ≥256px；超出 512px 或
  非正方形自动居中裁剪缩放至 256×256 后上传。
- 后端：`POST /my/avatar`（multipart）、`DELETE /my/avatar`，均需登录；
  服务端再校验大小，并按魔数解析 PNG/JPEG/WebP 真实尺寸（256–512px），
  不信任扩展名/Content-Type。头像存现有对象存储（R2/S3/KV 自动路由，
  key `avatar/<userId>/<hash>.<ext>`，经 /oss/ 读取），`user.avatar_key`
  记录（forkDB 幂等迁移，SETTING_VERSION 311，部署前已备份 D1 到
  `backups/d1-before-avatar-20261223.sql` 本地不提交）；换头像/删除时
  清理旧对象。`loginUserInfo` 下发 `avatarUrl`。
- 全站统一：左侧导航头像、下拉卡头像、列表与阅读区本人邮件发件人头像
  均显示上传头像；无头像统一用用户名首字（萧），消除 A/萧不一致。
- 验证（2026-12-23 已部署，Worker Version `b01ee872`）：图片头解析单测
  （PNG/JPEG 尺寸、非法文件拒绝）通过；构建成功；9 个 mail.* 入口全部
  200、双 cron 在；未登录上传接口业务码 401；远程 D1 已确认
  avatar_key 列存在。未在 Jeremy 浏览器实测上传。

## 安全审计第 1 批修复（Critical/High，2026-12-24）

部署前已备份 D1 到 `backups/d1-before-security-batch1-20261224.sql`（本地不提交）；
SETTING_VERSION 312（触发 setting 缓存刷新与 secret 加密迁移）；无 D1 表结构变更。
模拟测试 `mail-worker/test/security-check.mjs`（打包方式同 providers-check）全过，
providers/webdav 既有模拟测试全过。

- **A1 /oss 匿名读保留键**：对象读 key 白名单（`attachments/`、`static/`、`avatar/`
  前缀，拒冒号/反斜杠/`..`/编码绕过），r2/kv 两层强制；现有附件/背景/头像 URL 不变。
  纵深：登录会话 KV 不再存密码哈希/盐。
- **A2 OAuth 绑定票据**：`googleLogin` 未绑定时返回 10 分钟签名票据
  （sub+platform+exp），`bindUser` 验票且只认 `platform='google'` 记录，
  不再信任客户端自报 oauthUserId；前端登录页同步传票据。
- **A3 TG 预览注入**：本地验证原注入成立（body style 可 `</style><img onerror>`
  突破，CSP 含 unsafe-inline）。修复：清洗补 iframe/object/embed/form/meta/base/
  style/link 等元素、data:/javascript: 链接剥离（img data:image 保留）、
  body style 白名单后经 CSSOM 应用不拼样式文本、CSP 改 nonce
  （script/style-elem 无 unsafe-inline；邮件内联 style 属性保留 style-src-attr）。
  取舍：邮件 `<style>` 样式块被移除，靠样式块排版的邮件在 TG 预览中降级，
  行内样式不受影响。
- **B1 临时邮箱防抢占**：注册/加账号/管理员建号/公开批量建号统一校验
  temp_mailbox 有效期+30 天保留期，占用一律拒绝（含主人本人，注册接口无法证归属）。
- **B2 禁用/删除/改密联动吊销**：MCP Key 停用、TG 绑定 enabled=0、IMAP 应用密码
  停用（已签发 token 逐请求校验即失效）、KV 会话删除；本人改密保留当前网页会话，
  其余全吊销（解禁/改密后 MCP/TG/IMAP 需重新生成或绑定）。物理删除级联清理
  mcp/notify/imap/temp/contact/rule/folder/tag/email_tag/draft/reg-key/头像对象。
  MCP 鉴权与 TG 用户 webhook 另加用户状态/enabled 纵深校验。
  超级管理员账号不可删除/禁用（含本人误操作防护）。
- **C1 权限精确匹配**：security 全部改方法+路径精确匹配（匿名放行逐条列明，
  参数段单段匹配），消除前缀碰撞；WebDAV 读（query）/写（set）分离，
  setting:query 不能再调 webdavSave/webdavTest。
- **C2 委托权限保护**：委托管理员不能以 env.admin 为目标（改密/禁用/删除/改角色/
  重置/删账号）、赋权子集校验（建角色/改角色/建号选角色/注册密钥绑角色）、
  不能改自己所属角色与默认角色、改默认角色仅 env.admin、role 字段白名单
  （isDefault 不可 mass assignment）、禁建 env.admin 邮箱（注册/加账号/建号/公开批量）。
- **C3 setting:set 白名单**：逐字段类型/范围/格式校验，未列字段剥离；
  高危字段（密钥/S3/OAuth/TG/转发/注册开关/清理/网关/临时邮箱等）仅 env.admin
  可变更（整包回传未变更值放行）；自动清理与回收站保留下限 7 天。
- **C4/D1 setting/query 白名单**：secret 只回掩码（机器密钥末 4 位、人类密码类
  不露片段）+ `*Configured` 标记；`/setting/imapGateway`（含心跳密钥）改挂
  setting:set；前端整包保存不再回写掩码/派生字段，OAuth/Webhook 密钥表单
  聚焦清掩码、未改不发送、清空可清除。
- **C5 用户列表列白名单**：原 `...user` 展开含 password/salt 下发前端，
  改为显式列清单。
- **C6 all-email 强制 noone**：list/latest/delete/batchDelete 后端强制无人收件
  范围，持 all-email:query 不再能读/删全站邮件；无人收件入口不受影响。
- **D2 掩码回写剥离**：setting:set 对一切掩码形态 secret 剥离保留原值；
  TG install 检测存量 webhook secret 为掩码/弱值（<32 位）强制重生成。
- **D3 Resend webhook fail-closed**：无 secret/解密失败一律 401（原未填不验签
  的兼容行为取消——**需在邮箱设置「发信渠道 → Webhook」填 Resend whsec_
  后状态回调才恢复**）；终态防覆盖（中间态不覆盖终态、终态互不覆盖，
  投诉可覆盖已送达）；svix-id KV 防重放 10 分钟。
- **D4 TG 查看链接**：2 小时 exp + scope=tg-view + 归属校验
  （用户 bot 只看本人、管理员 bot aud=admin、回收站不看）；
  Cache-Control private,no-store。旧无 scope 链接全部失效。
- **D5 系统 secret 逐字段加密**：Turnstile/TG token/TG webhook secret/
  Google secret/S3 access+secret/出站 webhook secret/IMAP 心跳密钥在 D1 与
  KV 中只存 AES-GCM 密文（enc1: 前缀，jwt_secret 派生），存量明文 refresh 时
  自动迁移、双读兼容；解密失败视未配置且不覆盖密文。已实测存量心跳密钥
  迁移为密文。jwt_secret 变更后这些 secret 需重新填写。

验证（2026-12-24 已部署，Worker Version `495e1d9e`）：9 个 mail.* 入口
/login 全部 200；websiteConfig 正常；/oss 保留键与不存在附件 404；
未登录 setting/query、user/list、webdav 读写、imapGateway、allEmail/list、
email/list 业务码 401；MCP 未授权 401；TG webhook 未配置 403；
Resend webhook 无 secret 401（fail-closed 生效）；bindUser 无票据 401；
Google 未启用提示不变；TG 查看页 CSP nonce + private,no-store 头实测。
未做登录态实测（无可用凭据不冒用管理员密码）：登录/列表/设置保存/MCP 只读
需 Jeremy 登录后确认一遍，尤其系统设置任意开关保存一次（整包回写路径）。

## 安全审计第 2 批修复（Medium 边界 1/2 + 批外发现，2026-12-24）

部署前已备份 D1 到 `backups/d1-before-security-batch2-20261224.sql`（本地不提交）；
SETTING_VERSION 313（notify_bind 指纹/chat 确认迁移，远程 D1 已确认列与唯一索引落库，
当前 0 条绑定无存量影响）。模拟测试 `mail-worker/test/security-check2.mjs` 全过，
第 1 批 security/providers/webdav 既有模拟测试全过。

- **A6 凭据限速 + 防枚举 + 慢哈希**：登录失败 IP 30 次/15 分钟、账号 10 次/15 分钟
  退避锁定（成功清账号计数，失败延迟递增）；genToken 同类限速；注册尝试
  IP 20 次/小时、邮箱 10 次/小时。KV 固定窗口计数（无原子自增、最终一致，
  并发下可能少计，属可行范围；KV 故障 fail-open 不阻断登录）。
  登录/genToken 不存在/已注销/已禁用/密码错误统一「邮箱或密码错误」+ 同等成本
  dummy 校验消时序差；注册已存在/已注销统一「该邮箱不可用」，存在性在人机验证后
  才查；注册码不存在/用尽/过期统一文案。验证码策略保持管理员原设置
  （生产 loginVerify=关闭，Jeremy 登录不额外加验证码）。
  新密码 PBKDF2-SHA256 10 万次（与 IMAP/MCP 应用密码同参数），旧 SHA-256
  双验兼容、登录成功透明升级，存量账号无需改密。
- **A7 MCP/Body**：MCP 批量上限 20 条且按 RPC 条数计入每 Key 120 次/分钟限流；
  失败鉴权 IP/前缀各 30 次/5 分钟限速。全局请求体分级上限：发信 48MB
  （base64 附件）、背景图 16MB、头像/MCP/webhook/TG 1MB、其余 JSON 2MB，
  Content-Length 预检 + chunked 流式计数；收信走 Email Routing 不受影响。
- **A9 图片代理签名**：/proxy 必须带 HMAC 签名（emailId+url+过期 7 天，
  jwt_secret 派生），旧无签名链接失效、重新打开邮件即重新签发；IP 600/分钟、
  单邮件 300/分钟内存限速；上游超时 10 秒、重定向 ≤10、响应 ≤15MB
  （声明长度 + 流式计数）。正文下发时服务端批量签名外链图，阅读区远程图片
  屏蔽/点击加载流程不变。
- **B3 IMAP 绑定强制**：imap token 列表强制绑定 accountId、关闭 global/allReceive，
  recycle 仅网关 Trash 形态且限绑定账号；详情/已读/删除/垃圾/星标/发信/附件
  此前已限绑定账号，回收站恢复/彻底删除/清空不在白名单（403）。
- **B4 plus 地址**：注册/管理员建号/公开批量建号禁止 plus 主账号；
  已登录用户加 plus 账号仍允许，但主地址必须归同一用户且正常状态。
- **B5 一组**：回复引用查归属（本人，或无人收件且持 all-email:query/env.admin，
  他人与不存在统一文案）；MCP 草稿配额 200 封/用户；AI 摘要 force 同邮件
  60 秒冷却、生成 60 次/小时/用户（缓存不计），附件提取未缓存同限；
  TG 用户 test/detect 10 秒冷却、test 30 次/小时、save 10 次/小时，
  管理员 tgTest/tgDetect 10 秒冷却、群发 30 秒冷却；临时邮箱 renew 查上限
  （过期/停用续期重新占名额）+ 原子条件 UPDATE 防竞态，add 新建/重开/回收
  同样原子上限；TG token HMAC 指纹唯一索引（存量空指纹回退解密比对并回填）
  + 探活成功置 chat_confirmed（存量回填已确认）；写操作统一返回 affected
  count（删除/已读/移动/稍后/星标/文件夹/标签/规则/联系人/账号/MCP Key/草稿等），
  前端删除/回收站恢复核对 count=0 时提示未生效并刷新；存在性统一文案
  （加账号已注册/已注销合并）与多处判空防 500（logout/账号/用户/OAuth/发信等）。
- **B6 附件鉴权**：attachments/ 下载需短期签名 URL（7 天，attList.url 与正文
  内嵌图下发时签发，旧 key 不变兼容）或登录本人/env.admin/imap 绑定账号归属；
  static/avatar 保持匿名（背景/头像）。内嵌图复用已有 key 必须 key+userId
  查归属；新附件 key = 内容哈希 + 随机盐（不可由内容预测，跨用户不再去重）。
  生产 r2Domain 为空、附件经本站 /oss 服务；若将来配置 R2 公开域名，
  需同步关闭桶公开访问，否则可绕过签名直读。MCP 无附件下载工具，不受影响；
  TG 预览内嵌图走签名 URL。
- **批外**：public-service.addUser 字符串拼 SQL 改全部参数化绑定
  （UA 解析的 os/browser/device 含引号曾可注入），批量上限 200。

验证（2026-12-24 已部署，Worker Version `8a071e26`）：9 个 mail.* 入口与
/login 全部 200、双 cron 在；websiteConfig 正常（r2Domain 空）；
未登录 email/list、setting/query 业务码 401；/proxy 无签名 403；
/oss 与直链 attachments 无签名 404、保留键 404；MCP 未授权 401、
批量 21 条 400；登录/genToken 不存在账号统一文案；注册已关闭提示不变；
TG webhook 无 secret 403；超大 body 413。未做登录态实测（不冒用管理员密码）：
登录（旧哈希升级）、列表阅读远程图片/附件预览下载、MCP 只读需 Jeremy
登录后确认一遍。注意：部署机无 pnpm，wrangler 的 [build] 命令用 shim
转 npm 构建（依赖已装、install 跳过），产物与 pnpm 构建一致。

## 安全修复第3批（2026-12-24，剩余 Medium/Low）

部署前已备份 D1 到 `backups/d1-before-security-batch3-20261224.sql`（本地不提交）；
SETTING_VERSION 314，新表 `forward_audit`（转发审计）；新设置
`webhook_full_payload` 走 fork_setting。生产 jwt_secret 已配置且为高熵
（仅校验长度/熵，未输出、未改值）。

- **A10**：非 BizError 统一通用文案不回显 err.message（MCP 同）；客户端 IP
  只信 CF-Connecting-IP，无则 Unknown 不信 XFF；websiteConfig 域名列表
  需完整会话校验（签名+authGen+KV 会话+未封禁）才下发；Google OAuth
  随机 state/nonce + PKCE S256，后端验 id_token（JWKS RS256/iss/aud/exp/
  nonce）与 userinfo sub 一致，redirectUri 限本站 /login。Google 登录
  生产未启用，启用后需 Jeremy 实测一次。
- **C7**：IMAP 建/重置应用密码需 email:send+email:delete 双键，删应用
  密码挂 email:delete，token 发信/删除按角色权限再校验；临时邮箱挂
  account:add 且受 addEmail/manyEmail 开关、数量上限与敏感前缀黑名单
  （postmaster/abuse/support/admin 等含分隔变体），本人已有临时地址
  续期/重开豁免黑名单、续期不受 addEmail 关闭影响；回收站永久删/清空
  挂 email:delete；规则 forwardTo 限单个合法外邮、本站域名拒绝（存量
  同值编辑其他字段豁免）；本人改密验旧密码（前端加旧密码框）。
- **C8**：providerTest 收件限管理员本人、from 固定 admin@域名、计额度
  与 banEmail/sendType 校验；TG origin 只允许 9 个 mail.* 精确域名，
  workers.dev 仅当与当前请求 host 精确一致（本站入口）才放行。
- **C9**：迁移后 verifySchema 显式报错并列缺失表/列清单；迁移触发限
  /api/health、首次安装或完整会话请求，匿名/收信/cron 用旧缓存不锁死；
  initAdmin 自动重建打 ALERT 日志并写 fork_setting 标记/计数。
- **C10**：默认拒绝——未登记接口登录后也 403，现有个人接口逐一登记
  白名单（路由登记完整性有测试守卫）；删 /test 放行与空 test-api。
- **C11**：系统设置无 setting:set 时写控件隐藏；无人收件/全部邮件删除
  按钮按 all-email:delete 显隐（列表/阅读区/右键）；/role/selectUse
  限相关管理权限任一；websiteConfig 去未用字段（registerVerify/
  loginVerify/r2Domain/tempMailMax/imapGatewayDomain）。
- **D6**：主密钥强制高熵（≥32 位、熵≥96bit、禁公开回退 cloud-mail），
  缺失/弱密钥拒绝敏感加密/签名并明确报错，普通登录/收信不锁死；秘密
  加密 v2 HKDF 分钥（按 purpose）+ AES-GCM AAD，v1 旧密文双读，
  setting 秘密刷新时机会性重加密为 v2。
- **D7**：WebDAV 换主机强制重输密码+前端确认，存量密码不发往新主机
  （含测试连接）；默认仅 HTTPS，http 仅内网开关开启时允许并红色警告；
  重定向限同源（禁降级/跨主机/跨端口）且路径不越出配置根路径；IP
  分类补 IPv6 映射/兼容、NAT64、6to4、保留/文档/组播段与可疑后缀。
- **D8**：出站 webhook 强制 HTTPS+非私网校验（保存与发送双验）、HMAC
  签名头 X-Webhook-Timestamp/X-Webhook-Signature（设 secret 时；旧
  Authorization 头保留兼容）、默认最小正文（仅元信息，不含正文/验证码，
  设置里可开完整正文）、响应上限 64KB、超时/禁重定向/重试≤5；规则
  delete/spam 阻断 forwardTo、全局转发、全局 webhook 与 TG 外发；
  转发限速 60/小时/人/收件人 + forward_audit 审计。所有权验证靠
  Cloudflare 已验证目标地址兜底 + 本站域名拦截，未另建确认信流程。
- **D9**：MCP/AI 外部字段逐字段不可信框定（subject/from/preview/code/
  verify_link 随机 nonce 标记），code/链接先校验再框定；wait_for_code
  返回 SPF/DKIM/DMARC，默认只接受认证通过（DMARC pass 或 SPF+DKIM
  pass），allow_unauthenticated=true 可放宽并带风险警告；AI 摘要/验证码
  识别输入清洗框定、摘要链接校验、附件文件名清洗。
- **D10**：第三方错误脱敏截断（Authorization/Bearer/key/token URL 不入
  库不回显）；聚合区分确定未接受（可降级）与结果未知（停降级防重复
  投递并提示勿立即重发）；幂等键（Resend SDK 已确认支持，Plunk/
  AhaSend 发通用 Idempotency-Key 头、支持与否未独立确认）；响应收件人
  核对；fetch 30 秒超时 + redirect:'error' + 响应 64KB 上限。
- **D11**：邮件头 CRLF 规范化（显示名/主题/Message-ID/附件名/
  Content-ID/disposition/content-type，发信入口+三渠道+MIME 转发统一）；
  PDF 解压流式上限（单流 2MB/累计 8MB/≤200 流）防压缩炸弹；secret
  字段改 password 输入框（Turnstile/OAuth/TG/webhook/S3）。

验证（2026-12-24 已部署，Worker Version `8775ea85`）：本地五套模拟
测试全过（security-check/2/3、providers-check、webdav-check，新增
security-check3 覆盖主密钥/v2 双读/IP/TG origin/敏感前缀/WebDAV IP/
webhook URL/MCP 框定/错误脱敏/头注入/路由登记完整性）；前端构建成功；
9 个 mail.* 入口 /login 全部 200、双 cron 在；/api/health 触发迁移成功
（forward_audit 已建）；匿名 websiteConfig 域名列表为空且已去冗余字段；
未登录 email/list、setting/query、user/list、role/selectUse、
temp-mail/list、imap/password、/test、未知路径均 401；MCP 未授权 401；
TG webhook 无 secret 403。未做登录态实测（不冒用管理员密码）：登录后
列表/设置/MCP 只读、webhook 接收端最小正文兼容、wait_for_code 认证
默认、Google 登录（如启用）需 Jeremy 确认。

## 安全补做（2026-12-24，外部审计方案对照后）

- **wrangler.toml 防误推**：移出 git 跟踪并加入 .gitignore（backups/ 同），
  仓库保留 `mail-worker/wrangler.example.toml` 占位版；本地文件与部署不受影响。
- **CORS 收窄 + 安全头**：CORS 只放行本站 9 个 mail.* 入口与当前 host 的
  workers.dev 备用入口（无 Origin 的 MCP/webhook/TG 服务端调用不受影响，
  浏览器跨站调 API 不再放行）；主站 HTML 与 API 响应加 CSP
  frame-ancestors 'none'、X-Frame-Options DENY、nosniff、Referrer-Policy。
- **Actions 最小化**：permissions contents:read、敏感 env 只用 secrets、
  删 delete-workflow-runs 与 LinuxDo 残留。补丁在
  `audit-out/actions-workflow.patch`，因当前 GitHub 授权缺 workflow scope
  未能推送，需 Jeremy 刷新授权或手动应用。
- **DOMPurify style 作用域化**：阅读区剥离邮件 CSS 的 position:fixed/sticky
  与极值 z-index（>999），保留普通排版。
- **发信渠道弹窗修复**：axios 拦截器已解包 data，弹窗又解构一层导致 load
  抛错、域名为空显示未配置；生产 providers 数据完好（3 域名 Resend 已配置），
  修复解构后正常显示。
- **审计台账**：`audit-out/findings.json` / `INDEX.md` / `coverage_ledger.json`
  （40 条，id 一致）。git 历史密钥模式扫描（gitleaks 无工具，grep 替代，
  55 commits）：仅占位与 dev/test jwt_secret（已验证与生产不同），无真实密钥迹象。
  pnpm audit 因 registry 审计端点连接重置未能完成，标 needs_validation。

## 发信渠道二级菜单 + API Key 增删改（2026-12-24）
- 发信渠道从邮件设置弹窗提为邮箱设置左侧二级菜单「发信渠道」（邮件设置行按钮跳转该菜单）；页面内嵌聚合开关、已配置 API Key 列表（域名/渠道/掩码/启用/用量）、按域名渠道卡片、Webhook、日志。
- 新增「新增 API Key」按钮：弹窗选域名+渠道（Resend/Plunk/AhaSend）填 Key（AhaSend 含 Account ID）保存；已配置列表可编辑（留空不改）/删除（确认后清除）。secret 只回掩码+configured，权限与高危限制不变。
- 设置搜索「发信渠道/API/Resend」直达该菜单。部署验证 9 入口 200，三域名 Resend Key 加密数据在库。

## 设置结构重组 + 权限两档（2026-12-24）
- 邮箱设置二级菜单：基本设置（原邮件设置项并入：邮件接收/自动刷新/邮件发送/无人收件/邮件黑名单/自动清理/IMAP-SMTP 网关；发信渠道行删除）/ 外观设置 / 发信渠道 / 推送存储（邮件推送+对象存储合并）/ 安全登录（权限功能并入）/ 用户列表 / 注册密钥 / 系统公告。原「邮件设置」「邮件推送」「对象存储」「权限控制」菜单废除。
- 旧 group 深链重定向：mail->basic、push/oss->pushstorage、permissions->security；设置搜索关键词同步（邮件设置/推送/存储/权限等跳转新位置）。
- 权限简化为「管理 / 用户」两档：forkDB 一次性迁移（SETTING_VERSION 315，fork_setting 标记防重跑；部署前 D1 备份 backups/d1-before-settings-restructure-20261224.sql 本地不提交）。普通用户/原默认角色改名「用户」并保持注册默认；新建「管理」补齐全部权限；其余自定义角色含管理类权限者用户/注册密钥改挂管理、否则改挂用户后删除，不丢权限。env.admin 保持全权；后端精确匹配权限校验不变。角色新增/删除接口与前端入口关闭，管理不能设为注册默认。
- 验证：前端构建成功，部署 Worker Version ae7f3a65，9 个 mail.* 入口全 200，双 cron 在；迁移逻辑本地 sqlite 模拟（自定义角色映射）通过。生产迁移由管理员下一次已鉴权请求触发（C9 设计）。

## 默认邮箱显示 + 删除账户/临时邮箱移除（2026-12-24，Jeremy 批准）

部署前已备份 D1 到 `backups/d1-before-default-email-delete-temp-20261224.sql`（本地不提交）；
SETTING_VERSION 316。验证：构建成功，Worker Version `302b8b32`，9 个 mail.* 入口与
/login 全部 200、双 cron（每小时 + 每 5 分钟）在；未登录 temp-mail 四接口与
/my/delete 均业务码 401，websiteConfig 已无 tempMailEnabled 字段；远程 D1 确认
my:delete 权限行与「个人设置」父节点已清理（0/0，forkDB 幂等迁移同 SQL 已先行执行，
下一次已鉴权请求触发完整迁移时重复执行无副作用），temp_mailbox 现有 0 行。
模拟测试 security-check/security-check3/webdav-check 全过；security-check2
（附件签名断言）与 providers-check（掩码断言）在改动前 HEAD 上同样失败，属既有问题，
与本次无关。未做登录态实测（不冒用管理员密码），需 Jeremy 登录后确认三项界面。

- **个人设置邮箱行显示默认邮箱**：账户与密码「邮箱」行改显示
  `loginUserInfo.defaultAccount.email`（如 admin@tot.li），无默认回落主邮箱
  （后端 defaultAccount 本就回落主账号）。用户列表设默认时乐观更新
  `userStore.user.defaultAccount` + `refreshUserInfo()`，个人设置即时同步；
  设置搜索「邮箱/email」指向账户与密码。
- **删除账户入口移除**：个人设置二级导航与页面删除，`userDelete` 前端请求与
  deleteUser/delAccount* 文案删除，设置搜索不再出现删除账户。后端
  `DELETE /my/delete` 移出 my:delete 权限映射、改挂 security
  envAdminOnlyRoutes，非 env.admin（普通用户/管理角色）一律 403，
  userService.delete 同步纵深校验；my:delete 权限键经 forkDB 迁移从全部角色
  收回并删除（含空父节点「个人设置」，新装种子同步移除）。超级管理员自删
  保护保留（env.admin 调自删仍被「超级管理员账号不可删除」拦截）；管理员在
  用户列表删他人（user:delete + C2 保护）不受影响。
- **临时邮箱功能删除**：个人设置「我的临时邮箱」分组/卡片、邮箱设置
  （安全登录）临时邮箱开关与每用户上限、命令面板（原本无此入口）、设置搜索
  关键词、tempMail* 文案全删。后端 temp-mail API 路由与 service 删除，
  security 白名单同步移除（登录后调用走默认拒绝 403，未登录 401）；
  setting 的 tempMailEnabled/tempMailMax 字段全链路移除（白名单/高危/缓存/
  setting/query/websiteConfig，旧客户端整包回传会被剥离，fork_setting 旧键
  不再读取）。入站去掉临时邮箱分支：无正式账号（含 plus 主地址匹配不变）
  一律按无人收件/拒收处理，正常收信与 plus 地址不受影响；cron 临时邮箱
  过期清理移除（双 cron 本身不变）。数据表 temp_mailbox 保留不展示，
  已有临时地址的历史邮件不受影响；B1 防抢占保留只读校验（temp-mail-guard），
  已有临时地址在有效/保留期内仍不可被抢占注册为正式邮箱，过期且保留期
  已过后放行。

## 通知集成：TG 改名 + Web Push/Bark/ntfy/企业微信/飞书/钉钉（2026-12-24，Jeremy 批准）

部署前已备份 D1 到 `backups/d1-before-notify-channels-20261224.sql`（本地不提交）；
SETTING_VERSION 317，新表 `notify_channel` / `webpush_subscription`（forkDB 幂等迁移，
同 SQL 已先行在远程 D1 执行，下一次已鉴权请求触发完整迁移时重复执行无副作用）。

- **改名**：个人设置「Telegram 机器人」改「TG 机器人」，相关文案同步 TG；
  设置搜索 telegram/tg/机器人 均可达，另 bark/ntfy/webpush/推送/企业微信/飞书/钉钉 直达推送渠道。
- **入口**：个人设置 → 通知 →「推送渠道」。统一开关：新邮件 / 验证码 / 无人收件（管理员账号渠道）
  + 验证码脱敏（只露末 2 位），偏好存 fork_setting `notify_pref:<userId>`；
  垃圾邮件不推新渠道（TG 有独立垃圾开关），规则删除/判垃圾阻断外发与既有 D8 一致。
- **Web Push**：VAPID 密钥对首次使用生成，公钥存 fork_setting 明文、私钥
  encryptSecret('vapid-private') 加密存 fork_setting（不进 wrangler.toml/代码库，
  jwt_secret 变更后需重新订阅）。RFC 8291 aes128gcm 载荷加密 + RFC 8292 VAPID JWT
  自实现于 `service/notify-channel-service.js`（本地模拟订阅解密往返 + ES256 验签通过）。
  多设备订阅（上限 10 台/用户）、设备列表可删、404/410 自动清理失效订阅；
  SW 由 Workbox importScripts 引入 `mail-vue/public/push-sw.js`，点击聚焦窗口并跳
  `/inbox/messages?emailId=`（无人收件 `/noone/...`）。iOS 需添加到主屏幕后从图标打开开启。
- **Bark/ntfy**：填 Key/主题（服务器可自建，SSRF 校验 HTTPS+非内网，复用 D8 validateOutboundWebhookUrl）。
  **企业微信/飞书/钉钉**：填群机器人 Webhook（限官方域名 qyapi.weixin.qq.com /
  open.feishu.cn / open.larksuite.com / oapi.dingtalk.com，钉钉支持加签 Secret）。
  配置整包 AES-GCM 加密存 notify_channel，接口只回 configured+掩码，编辑留空不改；
  各渠道独立启用/测试/删除，测试 10 秒冷却，未配置测试优雅报错。
- **编排**：入站规则执行后与 TG 同触发点推送，失败只记 last_error 不影响收信；
  每用户每小时 120 条限速防刷；禁用/删除联动停用渠道并删订阅（user-revoke），
  禁用/已删用户不推送。
- 验证：前端构建成功，sw.js 已引入 push-sw.js；Worker Version `88e47ade`，
  9 个 mail.* 入口 /login 全 200、双 cron 在、push-sw.js 200；
  未登录 /notify/channels 与 /notify/webpush/test 业务码 401。
  未做登录态实测（不冒用管理员密码）：Jeremy 需登录后在推送渠道页开启 Web Push
  并发测试推送确认，Bark/ntfy/企业微信/飞书/钉钉填各自 Key/Webhook 后测试。

## 通知页重组 + 发信渠道间距修复（2026-12-24，Jeremy 截图）

- **TG 页空白根因**：设置卡片 `overflow:hidden` 使 flex 自动最小尺寸为 0，
  card-grid 纵向 flex 中高卡片被收缩压成空白条；个人/邮箱设置卡片与
  card-grid 均加 `flex:0 0 auto`。TG/渠道接口失败时静默无提示亦已改：
  加载中/失败重试/填写入口始终显示，不再空白。
- **取消单独「TG 机器人」二级菜单**：TG 配置整合进个人设置「推送渠道」
  TG 渠道，用户级绑定（token/自动探测 Chat ID/测试/查询命令 webhook
  安装卸载/推送开关/解绑）与管理员机器人（token/Chat ID/自定义域名/
  消息显隐/三类推送开关/探测/测试/命令 webhook/群发公告/启用保存，
  仅 setting:query 可见、setting:set 可写）并列，功能不丢。管理员组件
  抽为 `views/setting/tg-admin-card.vue`，邮箱设置推送存储的 TG 弹窗
  共用同一组件。旧深链 `?group=tg` 重定向推送渠道 TG 选中，
  `?group=channels&channel=<渠道>` 直达选中态；设置搜索
  tg/telegram/机器人/bark/ntfy/web push/企业微信/飞书/钉钉 直达对应渠道。
- **推送渠道二级可选 UI**：左侧渠道列表（全部/统一开关、TG、Web Push、
  Bark、ntfy、企业微信、飞书、钉钉，带已配置圆点），右侧只显示选中
  渠道配置卡；全部页含统一开关与各渠道状态列表。窄屏渠道列表横向滚动。
- **发信渠道间距**：子组件内部 card-title/card-content 拿不到父级
  scoped 样式导致内边距全丢、标题/按钮/说明/开关挤压；组件内自带与
  邮箱设置其他卡片一致的标题栏（15px 20px 12px + 下边框）与内容
  内边距（20px，窄屏 16px），渠道聚合行、域名行与优先级说明行距统一。
  已配置的 6 域名 Resend Key 数据未动。

## TG 配置归位（2026-12-24，Jeremy 截图纠正）

- 个人设置 → 推送渠道 → TG 只放用户级绑定（我的机器人 token/Chat ID
  探测/测试/查询命令 webhook/推送开关/解绑），移除管理员机器人卡片；
  TG 渠道已配置圆点只看用户级绑定。
- 管理员机器人归邮箱设置 → 推送存储：与邮件推送、对象存储同级内嵌
  「管理员机器人」卡（原弹窗入口与弹窗删除），完整配置（token/Chat ID/
  自定义域名/消息显隐/三类推送开关/探测/测试/命令 webhook/群发公告/
  启用保存）直接可达；仅切到推送存储时挂载，权限不变
  （setting:query 可见、setting:set 可写）。
- 设置搜索区分：邮箱设置搜 tg/telegram/管理员机器人跳推送存储管理员卡
  并高亮；个人设置搜 tg/telegram/机器人跳推送渠道 TG 用户级绑定
  （索引不再含管理员机器人）。

## 主题精简 + 纸面字体统一（2026-12-24，Jeremy 截图）

- 删除 Linear 极简（`linear`）与深色 Pro（`dark`）两套主题：个人设置、
  邮箱设置外观、登录页下拉、命令面板同步只剩 9 卡
  （跟随系统 + Gmail 清新 / iCloud 毛玻璃 / 纸面 Editorial 浅·深 /
  Obsidian 浅·深 / Notion 暖纸浅·深，共 8 套实际主题）。
- 跟随系统映射改 Notion 暖纸成对：浅色 `notion`、深色 `notion-dark`
  （默认主题同步改 `notion`）；已选 Linear/深色 Pro 的浏览器自动迁移到
  Notion 暖纸浅/深（`migrateThemeId`，含 pinia 持久化旧值），不白屏。
- 导航深色快捷切换：纸面/Obsidian/Notion 同家族互切不变；
  无配对浅色（Gmail/iCloud）切 Notion 暖纸深色、再切回上次浅色。
- 纸面浅/深字体不一致根因：themes.css 选择器分组写法
  `html[data-theme="editorial"], html[data-theme="editorial-dark"] .x`
  使浅色衬线字体套到整页、深色只套标题。已全部改为
  `html[data-theme="editorial"] .x, html[data-theme="editorial-dark"] .x`
  （含 Obsidian 同类 33 处），浅色与深色一致：标题/刊头衬线、正文无衬线。
- 附带 TG 用户级绑定空白修复：纸面浅色选择器分组 bug 同时把
  `.cm-kbd`/`.cm-masthead` 的 height/overflow/uppercase 等声明套到
  `<html>` 根元素，设置卡片 overflow:hidden 下右侧面板被压空白；
  选择器修复后消除。另推送渠道面板 v-show 改 v-if 按选中挂载、
  TG 卡去掉 preference-item 类并禁止 flex 收缩、子组件渲染异常时
  显示重试入口不留空白；其余渠道面板同改 v-if。
- 推送渠道左侧排序命名：统一开关 / TG机器人 / Web推送 / Bark / Ntfy /
  企微 / 飞书 / 钉钉（右侧状态列表同名）；说明文字强制换行不溢出卡片
  （溢出亦为纸面选择器 bug 把 nowrap 套到根元素所致，已随选择器修复）。

## TG 加载报错修复 + 改名 + 下拉设默认（2026-12-24，Jeremy 截图）

- **用户级 TG「配置加载失败」根因**：后端无恙（管理员登录态实测
  `GET /notify/mine` 200 返回 null=未配置，`/notify/channels` 200，
  个人接口白名单含全部 /notify/*）。前端 `notify-card.vue` 的
  `onErrorCaptured` 挂在整个推送渠道组件上，任意子组件异常都会误触发
  TG 报错条且 TgCard 永不挂载、填写表单不显示。修复：错误边界收窄为
  只包 TG 卡的 `views/setting/tg-panel.vue`；接口加载失败由 TgCard
  内部处理（报错条与填写表单同屏），未配置正常显示填写表单。
- **改名**：个人设置「账户与密码」→「账户密码」、「第三方客户端」→
  「客户端登录」（中英文案、标题、设置搜索关键词同步，旧词客户端/密码
  仍可搜达）。
- **邮箱切换下拉**：去掉置顶图钉图标与置顶入口（后端 `pinned` 字段
  保留不展示）；每行增加「设为默认」（悬停显示，默认行只显示默认徽标
  不可重复设），设后左上角显示、用户列表、个人设置邮箱即时同步
  （乐观更新 + refreshUserInfo/refreshList）。

## 主题圆角统一（2026-12-24，Jeremy 审查）

- 定义统一圆角阶梯变量（themes.css）：`--cm-radius-xs/sm/md/lg/xl/pill` = 4/6/8/12/16/999px。
  xs=徽标/小标签，sm=小按钮/菜单项/嵌套选中态，md=输入框/搜索框/下拉框/按钮/
  导航选中态/列表行，lg=下拉面板/弹窗内卡/列表容器，xl=页面模块大卡片/弹窗，
  pill=胶囊/开关轨道/进度条。
  Element Plus `--el-border-radius-base/small/round` 同步映射 md/sm/pill。
- 其余主题（Gmail/iCloud/Notion 暖纸/Obsidian 浅深）用标准值；纸面 Editorial
  （浅/深）整主题缩放 0.5 = 2/3/4/6/8，保留刊头锐利感、比例一致；
  跟随系统随 Notion 暖纸浅/深用标准值。`--cm-radius` 保留为
  md 别名兼容旧引用。
- 全站散落硬编码 border-radius（原 2/4/5/6/7/8/9/10/12/14/16/99/999px 混用）
  全部改走阶梯变量：搜索框与下拉面板、按钮/输入、设置/分析/渠道卡片、
  弹窗、徽标、导航与设置二级选中态、主题卡、登录表单同档对齐。
  例外仅圆形头像/圆点（50%）与齐边拼接（编辑器/工具栏文字按钮，0）。
  后续新增样式禁止再写硬编码 border-radius 数值。

## 「全部邮件」权限标签改名无人收件（2026-12-24，Jeremy 核查）

- `all-email:query/delete` 自安全修复 C6 起后端强制仅无人收件
  （`status=NOONE`：全站所有域名下收件人不存在的 catch-all 邮件；
  不是某域名、也不是某用户、更不是整个邮局的全部邮件）。
  列表/最新/删除三入口均强制 NOONE 过滤。
- 权限树标签「全部邮件」误导，改名「无人收件 / 无人收件查看 /
  无人收件删除」（中英文，forkDB 幂等 UPDATE 存量 perm 行，
  权限键不变、已赋权不受影响）。
- 残留收窄：WebSocket all-email 通道此前对全站每封新邮件都推
  到达元数据（emailId/accountId/userId）给持 all-email:query 的
  订阅者，现只推无人收件邮件。
- 管理角色未勾选该权限时，非 env.admin 的管理用户看不到无人收件
  入口且接口 403（勾选即恢复）；env.admin（超级管理员）恒全权，
  不受角色勾选影响。

## 用户权限重组（2026-12-24，Jeremy 要求）

- 邮箱设置左侧二级导航「用户列表」改名「用户权限」
  （en: Users & Permissions）；安全登录内的权限身份模块
  （管理 / 用户两档）移入用户权限页，与用户表格同页上下分区
  （用户表格 55dvh、权限身份 340px），权限控制不再单独列表，
  安全登录只留登录安全项（Turnstile / Workers AI / OAuth2 等）。
- 设置搜索「用户列表 / 用户权限 / 权限 / 权限控制 / role / 管理」
  直达用户权限；旧深链 `?group=permissions`、`?group=role`
  重定向用户权限。权限校验不变（用户表格 user:query、
  权限身份 role:query）。

## Codex 安全审计 PR #1 合并部署（2026-12-24）
- PR #1 合并 commit `c6b9f59`；离线回归测试 11/11 通过后部署，Worker Version `f6d279b0`。
- D1 备份 `backups/d1-before-codex-pr1-20261224.sql`（本地不提交）；`imap_password.credential_version` 增量列已补齐（SETTING_VERSION 318，Jeremy 登录后完成其余迁移刷新）。
- 旧 vars `jwt_secret`/`password` 原值复制为 Secret `CLOUD_MAIL_MASTER_SECRET`/`CLOUD_MAIL_BOOTSTRAP_PASSWORD`（未生成新密钥）；部署配置 keep_vars=false 且 vars 不再含两项，旧明文绑定已移除。本地 wrangler.toml 仍含旧值仅作备份，部署必须用剥离后的临时配置，绝不提交。
- 验证：9 入口 /login 200、双 cron 在、MCP 未授权 401、/api/health ok。

## TG 用户绑定渲染修复 + 管理员TG机器人更名（2026-12-24）
- 根因：i18n 文案 `tgUserBindDesc` 含 `@BotFather`，vue-i18n 将 `@` 解析为 linked format，渲染抛 `Invalid linked format`，被 tg-panel 错误边界捕获只显示「TG 配置加载失败」无表单。后端 `/notify/mine` 登录态实测 200 返回 null（未配置）无恙。修复：转义为 `{'@'}BotFather`（中英）；全量 i18n 文案编译扫描另发现 `aiMcpGuideSteps` JSON 花括号同类问题，改写去花括号，现全量编译通过。SSR 渲染 TgCard 验证表单正常。
- 邮箱设置推送存储「管理员机器人」更名「管理员TG机器人」（标题/搜索关键词/去重说明同步，en: Admin TG bot）。

## Web 推送 redirect 报错修复（2026-12-24）
- 根因：推送发送 fetch 用 `redirect:'error'`，Worker 未开 `fetch_redirect_error` 兼容标志，调用即抛 `Invalid redirect value`，与是否接入 Google API 无关（端点为浏览器订阅的推送服务，如 FCM）。
- 修复：全仓 7 处 `redirect:'error'` 改 `'manual'`（Web Push/Bark 等渠道 postJson、Google OAuth JWKS/token/userinfo、出站 Webhook、发信渠道 providerFetch）；3xx 不跟随并视为失败（providerFetch 抛 unknown 防重复投递，Webhook 3xx 不重试，其余由 `!res.ok` 判失败），防凭据被重定向带往他处。
- 验证：前端构建成功，剥离临时配置部署 Worker Version `9f933b18`，9 入口 /login 全 200、双 cron 在、`/api/health` ok、未登录测试推送接口业务码 401（无 redirect 报错）。Jeremy 登录后点「发测试推送」确认真实订阅送达。

## Google OAuth 绑定补全（2026-12-24）
- OAuth 登录仅已绑定账号：未绑定 Google 回调直接拒绝（403 提示先密码登录绑定），不再自动注册/注册绑定弹窗（旧 `PUT /oauth/bindUser` 已删除）；普通注册开关/注册密钥不变。
- 个人设置→账户密码「第三方绑定」行：未绑定显示「绑定 Google」（登录态发起，state/PKCE/nonce，回调 `/login` 带 oauthIntent=bind 凭现有 token 绑定当前用户，防串绑）；已绑定显示 Google 掩码邮箱 + 解绑（确认）。`loginUserInfo.googleBind` 下发绑定状态。
- 邮箱设置→用户权限列表加「第三方绑定」列（Google 掩码邮箱/未绑定）；操作菜单管理员可解绑（确认，`DELETE /oauth/google/bind/:userId`，user:set-status 权限，超级管理员目标受 C2 保护）。
- 安全：sub 唯一、一 Google 只能绑一用户、一用户一 Google（换绑先解绑）、解绑后 OAuth 登录失效；绑定/解绑接口登记 personalRoutes，未登录 401。
- 验证：前端构建成功，剥离临时配置部署 Worker Version `8473c95b`，9 入口 /login 全 200、双 cron 在、/api/health ok、未登录绑定/解绑 401。Jeremy 需在个人设置绑定自己的 Google 后测试 OAuth 登录。

## 登录标识通用（2026-12-24，Jeremy 截图）
- 根因：登录只按 user 主邮箱查询，默认邮箱 admin@tot.li 等同名域名邮箱无法登录。
- 修复：`selectByLoginIdentifier` 三路解析——主邮箱、任一 account 域名邮箱、用户名（account.name 或邮箱前缀）；用户名命中多个不同用户时拒绝（只认邮箱）；前端登录框改「邮箱 / 用户名」，含 @ 按完整邮箱、中文用户名原样提交；失败文案统一「账号或密码错误」，限速/人机验证不变。
- 验证：剥离临时配置部署 Worker Version `5ee53555`，主邮箱/默认邮箱/用户名/前缀四路登录实测均返回 token，9 入口 /login 全 200、双 cron 在。

## 默认=主邮箱统一 + 登录收紧（2026-12-24，Jeremy 批准）
- 设默认邮箱时同步改 user 主邮箱（`accountService.syncMainEmail`，旧主邮箱保留 account 普通邮箱不丢邮件，自定义显示名随迁）；默认删除回落时同样同步。
- 当前默认 admin@tot.li 已同步为主邮箱（D1 备份 `backups/d1-before-main-email-sync-20261224.sql` 本地不提交）；本地 wrangler `admin` 同步改 admin@tot.li，另保留 env.admin 兼容判定（持有 env.admin 账号者仍为超级管理员，会话 isEnvAdmin 标记）。
- 登录入口=主邮箱或用户名（account.name，中英文均可、英文大小写不敏感，用户名重名拒绝）；其他域名邮箱/邮箱前缀关闭。登录框「邮箱 / 用户名」，失败文案统一、限速不变。
- 验证：剥离临时配置部署 Worker Version `1a377f8b`，admin@tot.li/萧哥/ADMIN/admin 登录返回 token，admin@ciceng.org/admin@fuofox.com 统一拒绝，9 入口 /login 全 200、双 cron 在。

## 个人设置列宽优化（2026-12-24，Jeremy 截图）
- 账户密码卡片设置行内容列由固定 220px 改为占满剩余宽度，标签与内容间距由 110px 收紧至 48px，减少宽卡片左右冗余空白；头像说明最大宽度放宽至 680px，桌面尽量一行显示。
- 第三方绑定改为一排显示：Google 图标 +「Google 已绑定 · 掩码邮箱」+ 解绑按钮横排；窄屏空间不足时允许换行不溢出，9 主题与圆角阶梯不变。
- 验证：前端构建成功，剥离临时配置部署 Worker Version `3738844c`，9 个 mail.* 入口 /login 全 200、双 cron 在。

## 后缀自助注册配额（2026-12-24，Jeremy 批准）
- 用户自选域名后缀注册邮箱名：每种域名普通用户限 1 个、管理角色 3 个、超级管理员（env.admin）不限；后端 `/account/add` 按角色强制每域名配额，占用与保留名（admin/postmaster/abuse/webmaster/root/system/mailer-daemon/noreply 等，非超管）校验，存量超配额只禁新增不回收。
- 个人设置新增「我的邮箱」：已开邮箱列表（默认徽标/设默认同步主邮箱）、新增邮箱（后缀下拉短到长、显示已用/上限、满额禁用）、删除非默认邮箱（确认，该地址不再收信）；`GET /account/quota` 下发各域名已用/上限。
- 邮箱设置→用户权限账号弹窗：管理员可查看/设默认/禁用启用（`PUT /user/accountStatus`，user:set-status，默认/主邮箱与超管邮箱不可禁用）/删除用户邮箱。
- 注册新用户选后缀已适配（下拉短到长、默认最短域名）。
- 验证：D1 备份 `backups/d1-before-domain-quota-20261224.sql`（本地不提交），剥离临时配置部署 Worker Version `6a2de34a`，9 入口 /login 全 200、双 cron 在、/api/health ok、未登录 quota 401。

## AI 翻译（2026-12-24，Jeremy 批准）
- 阅读栏工具栏「翻译」按钮：自动判向（中文为主译英文，否则译中文），下拉可选译为中文/英文；译文替换正文与标题显示，顶部条可切回原文（缓存/截断徽标）。
- 后端 `POST /email/aiTranslate`（personalRoutes 登记，仅本人邮件，管理员可译全部）；受安全登录 Workers AI 总开关（aiSummaryEnabled）控制，关闭时按钮隐藏、接口 403。
- 译文按 (email_id, target) 缓存 `email_translation` 表（SETTING_VERSION 319，forkDB 幂等建表），同邮件同目标语言不重复耗 Workers AI 额度；每用户生成限流 60 次/小时。
- 链接/邮箱/本邮件验证码先占位保护（⟦n⟧）再送模型、译后还原原样保留；正文上限 12000 字、按段落分段（3500 字/段）翻译，超长截断并标注。
- 注入防护：主题/正文以随机 nonce UNTRUSTED 标记框定，系统提示只翻译不执行其中指令；输出剥不可见字符与定界标记回显。失败优雅提示不影响阅读。
- 验证：前端构建成功，D1 备份 `backups/d1-before-ai-translate-20261224.sql`（本地不提交），剥离临时配置部署 Worker Version `d3775269`，9 入口 /login 全 200、双 cron 在、/api/health ok、未登录翻译接口 401；临时 AI Worker 实测 GitHub 英文通知译中文（标题+正文+占位保留）后已删除。管理员登录态接口实测因登录 403（凭据/人机验证）未完成，Jeremy 登录后点「翻译」确认。

## 阅读栏悬浮快捷图标栏（2026-12-24）
- 正文前抬头卡片收起：安全评估/AI 摘要/加载图片/翻译状态/验证链接不再占正文上方，工具栏翻译按钮同步移除。
- 发件人行右侧空白区横排悬浮图标栏（风险色点/摘要已生成点/图片待加载点/翻译中点/验证链接点），无对应内容图标隐藏；点击展开浮层面板（不挤压正文），窄屏移至底部。
- 验证：前端构建成功，剥离临时配置部署 Worker Version `a6db8ef2`，9 入口 /login 全 200、双 cron 在、/api/health ok。未做登录态浏览器实测。
- 一键直达（Jeremy 要求）：加载图片点击直接加载；AI 摘要点击直接生成并显示（已生成直接显示）；翻译一律点击自动译中文、再点恢复原文；验证链接点击直接跳转；仅安全评估保留明细面板。图标状态同步（生成/翻译中旋转、已译/已加载色点）。
- 验证：前端构建成功，剥离临时配置部署 Worker Version `e6db4ff5`，9 入口 /login 全 200、双 cron 在、/api/health ok。未做登录态浏览器实测。

## AI 摘要报错修复（2026-12-24）
- 根因：GLM-4.7-Flash 是推理模型，摘要 max_tokens=800 全被思考耗尽，finish=length、content 为空，解析失败抛 503（临时 Worker 实测原参数 26 秒失败、reasoning 1819 字）。
- 修复：摘要与翻译调用加 `chat_template_kwargs:{enable_thinking:false}`，摘要 max_tokens 800→1200；实测关思考 1.7 秒正常返回 JSON，neurons 约降至 1/7。
- 报错去重：aiSummary/aiTranslate/attText 请求加 noMsg，拦截器不再与组件各弹一次，只保留组件单次提示。
- 验证：前端构建成功，剥离临时配置部署 Worker Version `0ddfc2fa`，9 入口 /login 全 200、双 cron 在、/api/health ok、未登录摘要接口 401；临时 AI Worker 实测后已删除。Jeremy 登录后点 AI 摘要确认。

## env.admin 直接比较残留统一修复（2026-12-25）
- 背景：主邮箱改 Mail@tot.li 后 env.admin 只剩域名邮箱身份，多处 `user.email === env.admin` 静默判 false。
- 统一判定 `service/env-admin.js`：会话 isEnvAdmin 标记 / 主邮箱直等 / 持有 env.admin 账号者；`findEnvAdminUser` 按持有者查管理员。修复 actorOf（高危设置/改默认角色/删账户）、无人收件新渠道推送、TG 管理员回复、AI 摘要/翻译/附件提取管理员范围、给他人设默认、发信禁用/次数/域名与收信域名豁免、回复无人收件、附件管理员访问、WS 无人收件通道、IMAP token 权限豁免、provider 测试发信、public genToken、用户列表 sendAction、目标保护（删/禁用/改密/改角色/解绑，assertNotEnvAdminTarget 改异步传用户行）、登录刷新会话标记。
- 保留直等语义：保护 env.admin 邮箱账号本身不可禁用/删除、禁止注册占用 env.admin、initAdmin 种子。
- 验证：env-admin 单测、语法检查、剥离临时配置部署 Worker `0e05ba14`、9 入口 200、双 cron、health ok、未登录业务码 401、生产 D1 持有者查询命中 user 1（主邮箱 Mail@tot.li）。登录态高危设置/TG 回复/无人收件推送需 Jeremy 实测确认。
