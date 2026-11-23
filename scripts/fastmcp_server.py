"""Minimal FastMCP server so `fastmcp dev inspector` has something to open."""
from fastmcp import FastMCP

mcp = FastMCP("Demo")


@mcp.tool
def ping() -> str:
    """Health check for the FastMCP inspector."""
    return "ok"


if __name__ == "__main__":
    mcp.run()
