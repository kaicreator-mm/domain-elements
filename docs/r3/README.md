# v0.1.0 R3 · Tally 组件盘点和跨项目复用

工作版本 0.1.0-alpha.4。alpha.3 保留给历史派生演练。R2.1 基线 task/domain-elements-v010-r21 @ 231cffae591a0380c5b26d6faab9a722c309f4ee。Tally 只读参照 44908465a8a9662380d40bfca7d03e42908d86ba。未变更宿主项目。

## 盘点口径

[inventory.json](inventory.json) 记录 Tally Web、Host、Engineering Business、Contracts 的 src 下 273 个非测试 JS/TS 源文件及 Git blob。按声明匹配 896 个直接导出名称，732 个文件内去重的静态导入标识。11 个文件提及 SDK。文本扫描不解析转导出、动态加载和传递依赖。使用以下命令找线索。

    node -e "console.log(require('./docs/r3/inventory.json').elements.filter(e=>e.scope==='candidate'))"
    node packages/cli/de.mjs search 'Task DAG页面'
    node packages/cli/de.mjs describe ui.dag.page

26 个名称以 Element 结尾的直接导出中，2 项已抽取测试选择逻辑，1 项只取 CompactAgent 的解析逻辑，9 项为待需求验证的候选，14 项暂留项目。页面、工具函数也可以提炼为组件。当前目录有 14 个实验性 ID，其中 10 个关联 Tally 源位置，含原有工程组件 2 项和本轮新增 8 项。两组统计有交集，不能相加。来源代表设计依据，功能范围以合同为准。

## 任务与证据

|节点|依赖|产出与核对|
|---|---|---|
|R301|起点|扩展现有 npm 工作区，保留 data 和 engineering 的 .2 版本|
|R302|301|固定两仓提交，来源引用到路径及符号|
|R303|302|盘点文件、导出、直接导入|
|R304|303|按项目耦合分类，剥离 Tally 路由、数据库及项目状态|
|R305|304|复用原有目录和工程算法，Host 的 SDK 存储与执行能力留在原项目|
|R306|305|inventory 与目录交叉核对，候选无执行绑定|
|R307|306|新增草稿同步、扁平记录序列化、Chat、Task DAG、列表|
|R308|306|保留反例与边界选择，新增模型策略建议、字段解析和整轮上下文裁剪|
|R309|307,308|契约、示例、包内 SKILL、白名单、目录生成、错误路径测试|
|R310|309|独立安装 consumer.mjs 和浏览器工作台联动|
|R311|309|[业务贡献指南](CONTRIBUTE.md) 及本地反馈规则|
|R312|310,311|全量检查、旧套件校验、记录限制|

## 接入

UI 可单装 @kaicreator/de-ui。使用打包工具时从 @kaicreator/de-ui/browser 导入 mountChat、mountDag、mountList。原生浏览器可直接使用包内 browser.mjs 和同级 index.mjs。无 DOM 环境从包根调用 chatPage、dagPage、listPage。CLI 只处理 JSON。示例见 examples/workspace/index.html。

~~~js
import {mountDag} from '@kaicreator/de-ui/browser'
const view = mountDag(document.querySelector('#tasks'), {
  tasks: [{id:'A', label:'导入', status:'pending', dependsOn:[]}],
  onSelect: id => console.log(id)
})
// 后续调用 view.update(tasks)，路由离开时调用 view.destroy()
~~~

状态取 pending、running、done、failed。图中未知依赖和环会报错。浏览器按层渲染，适合中小图，窄屏在图内横向滚动。列表行须带唯一字符串 id，其余值为字符串、布尔值或安全整数。Chat 使用纯文本和消息批次回调，宿主处理持久化、重试、权限和传输。当前未移植 Tally 整页、流式传输、附件、图编辑及服务端分页。上下文预算由调用方提供实际成本，路由建议不授予模型调用权限。未引入新的调度器或 SDK 运行时。

## 复验

    npm ci --offline --ignore-scripts --no-audit --no-fund
    npm run check
    node --test docs/r2-review/regression.mjs
    node examples/workspace/build.mjs preview.html
    python examples/workspace/smoke.py preview.html /path/to/chromium

最后一步可选，需要 Python Playwright 和 Chromium。Linux Node 24.24.0 全量 122/122，回归 4/4。首轮暴露旧契约枚举和混合版本错误码预期过时，改为精确枚举 21 个契约、验证版本拒绝，另补齐同版本缺依赖拒绝。R2 回归 D01 仅调整夹具选择方式，继续只取 data 与 CLI。历史三包与新六包均通过 verify。空目录空缓存安装当前六包，consumer.mjs 校验 14 个示例并组合新增能力。系统 Chromium 启动器缺少二进制，使用临时 Chromium 143，1280×940 与 390×844 均通过。未依赖浏览器下载运行示例。

这是合成工作台与离线技术验证。未在 Windows、macOS、真实业务仓库、真实模型或新的 SDK 真包环境验证。下次优先在 Tally 的一个实际列表入口并行保留旧实现，比较数据、筛选、键盘操作与导航。收集适配差异后再推进 Chat 和 DAG。
