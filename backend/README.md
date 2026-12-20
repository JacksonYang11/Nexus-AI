# Nexus 算薪服务

这套服务可以独立跑算薪流程，前端也可以通过同一套接口办理。按[项目首页](../README.md)启动后，数据默认保存在 Mac 用户目录的 `~/.nexus-payroll/local.sqlite3`。

## 跑一次完整自测

在项目根目录执行以下命令。自测会临时启动服务，分别读取 A 单位两套资料，检查每人工资、报表和更正记录，以及会话、SSE、动态思考调度和权限。测试使用独立的临时数据库和模拟模型响应。

```sh
backend/.venv/bin/python -B -m unittest discover -s backend -t . -v
```

如需用百炼和 DeepSeek 实测 A 单位脱敏资料，以及 B、C 单位的制度摘录，在项目根目录执行 `backend/.venv/bin/python -B -m unittest -v backend.live_check`。该命令会产生模型调用费用。只测 A 时，在命令末尾加上 `.Connected.test_payroll`。

## 手动试用

1. 打开[接口页面](http://127.0.0.1:18838/docs)，用业务员授权码创建客户。保存返回的客户编号。
2. 参考 [A 单位参数](a_rules.json)提交规则，换经理授权码审核。每次重启都会生成新授权码。
3. 切回业务员，选择工资月份并创建批次。原始资料先传影像，再导入 Excel。逐项核实后算薪，检查明细，再导出和归档。

本机可以直接识别图片和算薪。要使用在线模型，请将 [.env.example](.env.example) 复制为同目录的 `.env`（已有文件请直接编辑），填写密钥，选择服务后重启后端。详见[后端技术方案](../docs/后端技术方案.md)和 [OpenAPI](openapi.json)。

## 对话接口联调

- 使用业务员授权码，POST `/v1/clients/{client}/conversations` 创建会话，传入 `month`、`title`。GET 同一路径查看历史会话。
- POST `/v1/clients/{client}/conversations/{conversation}/messages` 发送 `month`、`text`、`request_id` 等字段，202 返回消息编号。使用 `model=true`、`cleared=true` 表示允许外发已脱敏文字；后端自动确定思考策略。实际办理继续按 `execute` 和业务权限校验。
- GET `/v1/clients/{client}/messages/{message_id}/stream?after=0` 订阅 SSE，HTTP 请求需带 Bearer 授权头。断线按最后收到的事件序号重连，GET 同消息路径和 `/trace` 获取已保存的回复与处理过程。
- 原同步 `/messages` 接口仍可使用。业务员可在会话中继续补充信息，模型疑问交由本人核实。重启中断的消息需先核对业务状态，再使用新请求编号继续办理。

联调字段及模型策略见[后端技术方案](../docs/后端技术方案.md)。当前前端原型尚需接入这些接口。
