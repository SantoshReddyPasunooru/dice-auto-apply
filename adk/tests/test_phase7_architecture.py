import importlib
import unittest


class PhaseSevenArchitectureTests(unittest.TestCase):
    def test_agent_compatibility_import_points_to_new_composition_root(self):
        legacy = importlib.import_module('job_auto_apply.agent')
        modern = importlib.import_module('job_auto_apply.agents.main_agent')
        self.assertIs(legacy.build_root_agent, modern.build_root_agent)

    def test_tool_discovery_is_metadata_only(self):
        result = importlib.import_module('job_auto_apply.tooling.discovery').discover_tools()
        self.assertTrue(result['read_only'])
        self.assertEqual([tool['name'] for tool in result['tools']], sorted(tool['name'] for tool in result['tools']))

    def test_shared_contracts_are_serializable_dataclasses(self):
        contracts = importlib.import_module('job_auto_apply.core.contracts')
        event = contracts.AgentEvent('run.created', 'run-1', 'intake')
        self.assertEqual(event.run_id, 'run-1')
        self.assertFalse(hasattr(event, 'token'))

    def test_specialist_catalog_declares_ownership(self):
        catalog = importlib.import_module('job_auto_apply.agents.subagents').specialist_catalog()
        self.assertIn('browser_observation', catalog)
        self.assertTrue(all(item['owns'] for item in catalog.values()))


if __name__ == '__main__':
    unittest.main()
