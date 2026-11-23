import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PHASE_2 = ROOT.parent / "2026-10-28-customer-gmail-profiles"
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(PHASE_2))
