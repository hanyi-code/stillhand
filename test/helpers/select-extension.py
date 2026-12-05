"""Confirm the real browser folder picker in an isolated Linux CI desktop."""
import os
import sys
import time
from collections import deque
import gi

gi.require_version('Atspi', '2.0')
from gi.repository import Atspi

if os.environ.get('CI') != 'true' or not os.environ.get('DISPLAY'):
    raise RuntimeError('This fixture requires an isolated CI display')

names = []
windows = []
for attempt in range(100):
    pending = deque([Atspi.get_desktop(0)])
    seen = 0
    while pending and seen < 4096:
        item = pending.popleft()
        seen += 1
        try:
            name = item.get_name()
            if len(windows) < 40 and name:
                windows.append((item.get_role_name(), name))
            if 'extension directory' in name.lower():
                children = deque([item])
                while children:
                    control = children.popleft()
                    role, label = control.get_role_name(), control.get_name()
                    if role == 'push button':
                        names.append(label)
                        if label in ('Open', 'Select') and control.get_state_set().contains(Atspi.StateType.ENABLED):
                            if Atspi.Action.do_action(control, 0):
                                sys.exit(0)
                    for index in range(control.get_child_count()):
                        children.append(control.get_child_at_index(index))
            for index in range(item.get_child_count()):
                pending.append(item.get_child_at_index(index))
        except Exception:
            continue
    time.sleep(0.05)
raise RuntimeError('Extension folder picker accept action unavailable: ' + repr(sorted(set(names))) + '; observed controls: ' + repr(windows))
