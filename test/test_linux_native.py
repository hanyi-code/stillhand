import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('stillhand_linux', Path(__file__).resolve().parents[1] / 'native/linux/desktop.py')
native = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native)


class States:
    def __init__(self, values): self.values = values
    def contains(self, value): return value in self.values


class Item:
    def __init__(self, role, name, children=None):
        self.role, self.name, self.children, self.parent = role, name, children or [], None
        self.flags = {'ENABLED'}
        self.value, self.clicked = 'AB', 0
        self.insert_bytes = None
        for child in self.children: child.parent = self
    def get_child_count(self): return len(self.children)
    def get_child_at_index(self, index): return self.children[index]
    def get_process_id(self): return 7
    def get_role_name(self): return self.role
    def get_name(self): return self.name
    def get_state_set(self): return States(self.flags)
    def get_parent(self): return self.parent
    def get_component_iface(self): return None
    def get_action_iface(self): return self if self.role == 'push button' else None
    def get_editable_text_iface(self): return self if self.role == 'entry' else None
    def get_text_iface(self): return self if self.role == 'entry' else None
    def get_value_iface(self): return None
    def get_n_actions(self): return 1
    def get_action_name(self, index): return 'click'
    def do_action(self, index): self.clicked += 1; return True
    def get_text(self, start, end): return self.value[start:end]
    def get_character_count(self): return len(self.value)
    def set_text_contents(self, text): self.value = text; return True
    def get_caret_offset(self): return 1
    def insert_text(self, position, text, byte_length):
        self.insert_bytes = byte_length
        self.value = self.value[:position] + text + self.value[position:]
        return True


class NativeLinuxTests(unittest.TestCase):
    def setUp(self):
        self.button, self.entry = Item('push button', 'Button'), Item('entry', 'Input')
        self.window = Item('frame', 'Window', [self.button, self.entry])
        desktop = Item('desktop', 'Desktop', [Item('application', 'App', [self.window])])
        flags = ['ENABLED', 'ACTIVE', 'SELECTED', 'FOCUSED', 'ICONIFIED', 'EDITABLE', 'PROTECTED', 'VERTICAL', 'HORIZONTAL']
        api = type('Api', (), {'StateType': type('StateType', (), {key:key for key in flags}), 'get_desktop': staticmethod(lambda index:desktop)})
        self.engine = object.__new__(native.Desktop)
        self.engine.api, self.engine.error = api, None
        self.engine.windows, self.engine.tokens, self.engine.snapshot, self.engine.window_serial = {}, {}, 0, 0
        self.original = native.process_identity
        native.process_identity = lambda pid:('fixture-start', '/fixture/application')
        self.target = {'pid':7, 'window_id':self.engine.list_windows()['windows'][0]['window_id']}

    def tearDown(self): native.process_identity = self.original

    def token(self, label):
        state = self.engine.observe(self.target)
        return next(row['element_token'] for row in state['elements'] if row['label'] == label)

    def test_semantic_click_and_unicode_values_do_not_request_focus(self):
        self.engine.act('click', dict(self.target, element_token=self.token('Button')))
        self.assertEqual(self.button.clicked, 1)
        self.engine.act('set_value', dict(self.target, element_token=self.token('Input'), value='中文'))
        self.assertEqual(self.entry.value, '中文')
        self.assertNotIn('ACTIVE', self.window.flags)

    def test_old_snapshots_refuse_before_input(self):
        token = self.token('Button')
        self.engine.observe(self.target)
        with self.assertRaises(native.Refusal) as error:
            self.engine.act('click', dict(self.target, element_token=token))
        self.assertEqual(error.exception.code, 'STALE_OBSERVATION')
        self.assertEqual(self.button.clicked, 0)

    def test_background_caret_insertion_uses_utf8_byte_count(self):
        self.entry.flags.add('FOCUSED')
        result = self.engine.keyboard('type_text', dict(self.target, text='中文', delivery_mode='background'))
        self.assertEqual(self.entry.value, 'A中文B')
        self.assertEqual(self.entry.insert_bytes, 6)
        self.assertEqual(result['delivery']['mode'], 'background')

    def test_foreground_requires_operation_consent_before_focus_or_input(self):
        with self.assertRaises(native.Refusal) as error:
            self.engine.keyboard('press_key', dict(self.target, key='F7', delivery_mode='foreground'))
        self.assertEqual(error.exception.code, 'FOREGROUND_APPROVAL_REQUIRED')
        self.assertNotIn('ACTIVE', self.window.flags)

    def test_minimized_actions_refuse_without_restoring_window(self):
        token = self.token('Button')
        self.window.flags.add('ICONIFIED')
        with self.assertRaises(native.Refusal) as error:
            self.engine.act('click', dict(self.target, element_token=token))
        self.assertEqual(error.exception.code, 'WINDOW_MINIMIZED')
        self.assertEqual(self.button.clicked, 0)
        self.assertIn('ICONIFIED', self.window.flags)

    def test_approval_process_identity_is_checked_again_before_input(self):
        with self.assertRaises(native.Refusal) as error:
            self.engine.window(dict(self.target, expected_started='old-process'))
        self.assertEqual(error.exception.code, 'TARGET_CHANGED')

    def test_focus_side_effects_are_unknown_and_never_replayed(self):
        self.button.do_action = lambda index:(self.window.flags.add('ACTIVE') or True)
        with self.assertRaisesRegex(RuntimeError, 'acquired focus'):
            self.engine.act('click', dict(self.target, element_token=self.token('Button')))


if __name__ == '__main__':
    unittest.main()
