# Nexus 算薪服务

这套服务可以独立跑算薪流程，前端也可以通过同一套接口办理。按[项目首页](../README.md)启动后，数据默认保存在 Mac 用户目录的 `~/.nexus-payroll/local.sqlite3`。

## 跑一次完整自测

在项目根目录执行以下命令。自测会临时启动服务，分别读取 A 单位两套资料，检查每人工资、报表和更正记录。测试使用独立的临时数据库。

```sh
backend/.venv/bin/python -B -m unittest discover -s backend -t . -v
```

如需用百炼和 DeepSeek 实测 A 单位脱敏资料，以及 B、C 单位的制度摘录，在项目根目录执行 `backend/.venv/bin/python -B -m unittest -v backend.live_check`。该命令会产生模型调用费用。只测 A 时，在命令末尾加上 `.Connected.test_payroll`。

## 手动试用

1. 打开[接口页面](http://127.0.0.1:18838/docs)，用业务员授权码创建客户。保存返回的客户编号。
2. 参考 [A 单位参数](a_rules.json)提交规则，换经理授权码审核。每次重启都会生成新授权码。
3. 切回业务员，选择工资月份并创建批次。原始资料先传影像，再导入 Excel。逐项核实后算薪，检查明细，再导出和归档。

本机可以直接识别图片和算薪。要使用在线模型，请将 [.env.example](.env.example) 复制为同目录的 `.env`（已有文件请直接编辑），填写密钥，选择服务后重启后端。详见[后端技术方案](../docs/后端技术方案.md)和 [OpenAPI](openapi.json)。
