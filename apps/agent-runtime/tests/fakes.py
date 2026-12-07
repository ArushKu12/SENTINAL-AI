"""Scripted stand-in for ChatOllama so the graph can be tested without a model."""

from typing import Any, Callable

from langchain_core.messages import AIMessage


class FakeStructured:
    def __init__(self, producer: Callable[[str], Any]):
        self.producer = producer
        self.prompts: list[str] = []

    async def ainvoke(self, prompt):
        self.prompts.append(prompt)
        return self.producer(prompt)


class FakeLLM:
    model = "fake-llm"

    def __init__(self, turns: list[AIMessage], structured: Callable[[str], Any]):
        self.turns = list(turns)
        self.seen: list[list] = []
        self.structured = FakeStructured(structured)

    def bind_tools(self, tools):
        self.tool_names = [t.name for t in tools]
        return self

    def with_structured_output(self, schema, method=None):
        return self.structured

    async def ainvoke(self, messages):
        self.seen.append(messages)
        if not self.turns:
            return AIMessage(content="done")
        return self.turns.pop(0)


def call(name: str, args: dict, id: str) -> dict:
    return {"name": name, "args": args, "id": id, "type": "tool_call"}
