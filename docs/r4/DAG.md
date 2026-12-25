# 任务依赖

[tasks.json](tasks.json) 为本轮机器入口。跨库 E01–E04 只在 Domain Elements 实施一次。共享文件串行修改。

```mermaid
flowchart TD
    E01 --> E03
    E02 --> E03
    E02 --> E04
    E03 --> E04
```

4 节点，4 条边。E01 与 E02 可分开开发，E04 统一注册并出具锁。
