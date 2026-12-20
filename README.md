# Nexus AI

Nexus AI 帮劳务派遣公司按月核算多家客户的员工应发工资。业务员导入考勤、扣款和制度，核对差异后生成工资表。经理审批薪酬规则，业务员负责归档。

## 在 Mac 上试用

在项目根目录运行以下命令。需要 Python 3.9 或更高版本，读取照片还需要安装 Xcode 命令行工具。

```sh
python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements.txt
backend/.venv/bin/python -B -m backend.local
```

打开[本机接口页面](http://127.0.0.1:18838/docs)，点击 Authorize，粘贴终端显示的业务员授权码。先建客户，再提交规则。切换经理批准后，就能按月导入资料、算薪和导出。按 Control+C 停止服务。

想先看完整操作，可打开[算薪流程指南](docs/算薪流程指南.html)或按[前端说明](frontend-react/README.md)启动工作台。两个前端目前使用本地样本，后端可单独试用。

## 工作原理

数字员工协助整理资料、解释规则和提示疑点。算薪程序只用已发布的规则和核实过的数据计算金额。每次归档保留输入和结果，方便复查。后端按任务自动选择模型思考策略，支持独立会话、消息与 SSE 处理记录，供工作台联调和恢复历史。

[后端上手与自测](backend/README.md) · [业务需求](docs/业务需求文档.md) · [后端技术方案](docs/后端技术方案.md) · [系统与 Agent 架构](docs/系统与Agent架构设计.md)

## 目录结构

| 目录 | 内容 |
| --- | --- |
| backend/ | 后端服务、接口定义及测试 |
| frontend-react/ | React 工作台 |
| frontend/ | 静态原型和[视觉规范](frontend/前端视觉规范.md) |
| docs/ | 业务需求、流程指南、技术方案与[规则模板](docs/企业薪酬规则通用模板.md) |
| 新建公司上传测试/ | 云杉设计有限公司脱敏建档示例，含员工、岗位工资和薪资制度 |
| 测试用薪酬数据/ | A、B、C 单位试算资料 |
| .agents/skills/ | 客户薪酬规则整理工具 |
