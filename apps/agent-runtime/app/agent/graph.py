from langgraph.graph import END, START, StateGraph

from app.agent.nodes import make_agent_node, make_analysis_node, make_tools_node
from app.agent.schemas import RCAReport
from app.agent.state import AgentState
from app.agent.tools import build_handlers, build_langchain_tools
from app.integrations.registry import IntegrationRegistry


def build_graph(
    registry: IntegrationRegistry,
    llm,
    *,
    max_iterations: int = 6,
    max_tool_calls: int = 16,
    supported_actions: set[str] | None = None,
):
    """agent <-> tools loop, then a single structured analysis step.

    Dependencies are injected (registry, llm) so tests can run the whole graph
    with fake integrations and a scripted model.
    """
    llm_with_tools = llm.bind_tools(build_langchain_tools())
    structured_llm = llm.with_structured_output(RCAReport, method="json_schema")

    def route(state: AgentState):
        last = state["messages"][-1]
        if state["iteration"] >= max_iterations or state["tool_calls"] >= max_tool_calls:
            return "analysis"
        if getattr(last, "tool_calls", None):
            return "tools"
        return "analysis"

    g = StateGraph(AgentState)
    g.add_node("agent", make_agent_node(llm_with_tools))
    g.add_node("tools", make_tools_node(build_handlers(registry), max_tool_calls))
    g.add_node("analysis", make_analysis_node(structured_llm, supported_actions=supported_actions))

    g.add_edge(START, "agent")
    g.add_conditional_edges("agent", route, {"tools": "tools", "analysis": "analysis"})
    g.add_edge("tools", "agent")
    g.add_edge("analysis", END)
    return g.compile()
