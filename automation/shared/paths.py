"""Filesystem locations shared by every automation module."""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONFIG_DIR = ROOT / "config"
DATA_DIR = ROOT / "data"
LOG_DIR = DATA_DIR / "logs"
WORKFLOWS_DIR = DATA_DIR / "workflows"
