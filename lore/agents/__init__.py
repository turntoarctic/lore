"""Agent 能力系统（DeepTutor 模式）：base_agent 是通用循环，每种 agent 一个子目录。

加一种 agent = 加一个子目录（agent.py 提供 build_xxx 工厂）+ 在 runner.py 注册。
"""
