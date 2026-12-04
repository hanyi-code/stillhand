"""Stillhand's AT-SPI adapter. Uses OS accessibility bindings, never another control engine."""
from collections import deque
import ctypes as C
import ctypes.util
import json
import os
import sys


ROLES = {'push button': 'Button', 'button': 'Button', 'entry': 'Edit', 'password text': 'Edit',
                 'text': 'Edit', 'link': 'Hyperlink', 'document web': 'Document', 'document frame': 'Document',
                 'scroll pane': 'Pane', 'scroll bar': 'ScrollBar', 'list': 'List', 'list item': 'ListItem',
                 'table': 'DataGrid', 'page tab': 'TabItem', 'check box': 'CheckBox', 'combo box': 'ComboBox'}

class Refusal(Exception):
    def __init__(self, code, message):
        super().__init__(message)
        self.code = code


def refuse(code, message):
    raise Refusal(code, message)


def process_identity(pid):
    with open('/proc/%d/stat' % pid, encoding='utf-8') as stream:
        # Fields after the final ')' start at process state (field 3).
        started = stream.read().rsplit(')', 1)[1].split()[19]
    return started, os.readlink('/proc/%d/exe' % pid)


class XKey(C.Structure):
    _fields_ = [('type', C.c_int), ('serial', C.c_ulong), ('send_event', C.c_int),
                ('display', C.c_void_p), ('window', C.c_ulong), ('root', C.c_ulong),
                ('subwindow', C.c_ulong), ('time', C.c_ulong), ('x', C.c_int),
                ('y', C.c_int), ('x_root', C.c_int), ('y_root', C.c_int),
                ('state', C.c_uint), ('keycode', C.c_uint), ('same_screen', C.c_int)]


class ClientData(C.Union):
    _fields_ = [('longs', C.c_long * 5), ('bytes', C.c_char * 20)]


class ClientMessage(C.Structure):
    _fields_ = [('type', C.c_int), ('serial', C.c_ulong), ('send_event', C.c_int),
                ('display', C.c_void_p), ('window', C.c_ulong), ('message_type', C.c_ulong),
                ('format', C.c_int), ('data', ClientData)]


class XEvent(C.Union):
    _fields_ = [('key', XKey), ('client', ClientMessage), ('padding', C.c_long * 24)]


class X11:
    def __init__(self):
        name = ctypes.util.find_library('X11')
        if not name or not os.environ.get('DISPLAY'):
            refuse('background_unavailable', 'No X11 connection is available; Wayland is not bypassed.')
        self.lib = C.CDLL(name)
        signatures = {
            'XOpenDisplay': ([C.c_char_p], C.c_void_p),
            'XDefaultRootWindow': ([C.c_void_p], C.c_ulong),
            'XInternAtom': ([C.c_void_p, C.c_char_p, C.c_int], C.c_ulong),
            'XGetWindowProperty': ([C.c_void_p, C.c_ulong, C.c_ulong, C.c_long, C.c_long,
                                   C.c_int, C.c_ulong, C.POINTER(C.c_ulong), C.POINTER(C.c_int),
                                   C.POINTER(C.c_ulong), C.POINTER(C.c_ulong), C.POINTER(C.c_void_p)], C.c_int),
            'XFree': ([C.c_void_p], C.c_int),
            'XStringToKeysym': ([C.c_char_p], C.c_ulong),
            'XKeysymToKeycode': ([C.c_void_p, C.c_ulong], C.c_uint),
            'XSendEvent': ([C.c_void_p, C.c_ulong, C.c_int, C.c_long, C.POINTER(XEvent)], C.c_int),
            'XSync': ([C.c_void_p, C.c_int], C.c_int),
            'XCloseDisplay': ([C.c_void_p], C.c_int),
        }
        for key, (args, result) in signatures.items():
            fn = getattr(self.lib, key)
            fn.argtypes, fn.restype = args, result
        self.display = self.lib.XOpenDisplay(None)
        if not self.display:
            refuse('background_unavailable', 'The X11 connection could not be opened.')
        self.root = self.lib.XDefaultRootWindow(self.display)

    def close(self):
        if self.display:
            self.lib.XCloseDisplay(self.display)
            self.display = None

    def property(self, window, name):
        atom = self.lib.XInternAtom(self.display, name.encode(), 1)
        if not atom:
            return []
        actual, fmt, count, remaining, data = C.c_ulong(), C.c_int(), C.c_ulong(), C.c_ulong(), C.c_void_p()
        result = self.lib.XGetWindowProperty(self.display, window, atom, 0, 4096, 0, 0,
                                            C.byref(actual), C.byref(fmt), C.byref(count),
                                            C.byref(remaining), C.byref(data))
        if result or not data.value:
            return []
        try:
            if count.value > 16384 or remaining.value:
                return []
            if fmt.value == 32:
                return list(C.cast(data, C.POINTER(C.c_ulong * count.value)).contents)
            if fmt.value == 8:
                return C.string_at(data, count.value).decode('utf-8', 'replace')
            return []
        finally:
            self.lib.XFree(data)

    def exact_window(self, pid, title):
        matches = [w for w in self.property(self.root, '_NET_CLIENT_LIST')
                   if self.property(w, '_NET_WM_PID') == [pid]
                   and self.property(w, '_NET_WM_NAME') == title]
        if len(matches) != 1:
            refuse('background_unavailable', 'AT-SPI window cannot be uniquely correlated with an X11 client.')
        return matches[0]

    def key(self, name):
        aliases = {'CTRL': 'Control_L', 'CONTROL': 'Control_L', 'SHIFT': 'Shift_L',
                   'ALT': 'Alt_L', 'WIN': 'Super_L', 'SUPER': 'Super_L', 'META': 'Super_L',
                   'RETURN': 'Return', 'ENTER': 'Return', 'ESC': 'Escape', 'ESCAPE': 'Escape',
                   'TAB': 'Tab', 'SPACE': 'space', 'BACKSPACE': 'BackSpace', 'DELETE': 'Delete',
                   'HOME': 'Home', 'END': 'End', 'UP': 'Up', 'DOWN': 'Down', 'LEFT': 'Left',
                   'RIGHT': 'Right', 'PAGEUP': 'Prior', 'PAGEDOWN': 'Next'}
        normalized = name.upper().replace('_', '').replace('-', '')
        symbol = aliases.get(normalized, name.lower() if len(name) == 1 else normalized)
        keysym = self.lib.XStringToKeysym(symbol.encode('ascii'))
        code = self.lib.XKeysymToKeycode(self.display, keysym) if keysym else 0
        if not code:
            refuse('KEY_UNSUPPORTED', 'No keycode exists in the current X11 keymap.')
        mask = {'CTRL': 4, 'CONTROL': 4, 'SHIFT': 1, 'ALT': 8, 'WIN': 64, 'SUPER': 64, 'META': 64}.get(normalized, 0)
        return code, mask

    def close_window(self, pid, title):
        atom = self.lib.XInternAtom(self.display, b'_NET_CLOSE_WINDOW', 1)
        if not atom or atom not in self.property(self.root, '_NET_SUPPORTED'):
            refuse('CLOSE_UNAVAILABLE', 'The window manager does not advertise normal window closure.')
        window = self.exact_window(pid, title)
        event = XEvent()
        event.client = ClientMessage(type=33, send_event=1, display=self.display,
                                     window=window, message_type=atom, format=32)
        event.client.data.longs[0], event.client.data.longs[1] = 0, 2
        if not self.lib.XSendEvent(self.display, self.root, 0, (1 << 19) | (1 << 20), C.byref(event)):
            raise RuntimeError('Close delivery outcome is unknown; inspect without replay.')
        self.lib.XSync(self.display, 0)

    def send(self, window, keys):
        prepared = [self.key(name) for name in keys]
        state, count = 0, 0
        for down, sequence in [(True, prepared), (False, list(reversed(prepared)))]:
            for code, mask in sequence:
                event = XEvent()
                event.key = XKey(type=2 if down else 3, send_event=1, display=self.display,
                                 window=window, root=self.root, state=state, keycode=code, same_screen=1)
                if not self.lib.XSendEvent(self.display, window, 1, 1 if down else 2, C.byref(event)):
                    raise RuntimeError('INPUT_RESULT_UNKNOWN: X11 delivery failed; no replay is safe.')
                state = (state | mask) if down else (state & ~mask)
                count += 1
        self.lib.XSync(self.display, 0)
        return count


class Desktop:
    def __init__(self):
        self.error = None
        try:
            import gi
            gi.require_version('Atspi', '2.0')
            from gi.repository import Atspi
            self.api = Atspi
            Atspi.init()
            Atspi.set_timeout(1000, 1500)
        except Exception as error:
            self.error = str(error)
        self.windows, self.tokens, self.snapshot = {}, {}, 0
        self.window_serial = 0

    def refresh(self, item):
        clear = getattr(item, 'clear_cache_single', None) or getattr(item, 'clear_cache', None)
        if clear:
            clear()

    def state(self, item, name):
        self.refresh(item)
        return item.get_state_set().contains(getattr(self.api.StateType, name))

    def children(self, item, maximum=500):
        for i in range(min(maximum, max(0, item.get_child_count()))):
            child = item.get_child_at_index(i)
            if child:
                yield child

    def list_windows(self):
        desktop, output, live = self.api.get_desktop(0), [], {}
        complete = True

        def discovered_children(parent):
            nonlocal complete
            count = parent.get_child_count()
            if count < 0 or count > 500:
                complete = False
            for index in range(min(500, max(0, count))):
                child = parent.get_child_at_index(index)
                if child is None:
                    complete = False
                else:
                    yield child

        self.refresh(desktop)
        for app in discovered_children(desktop):
            self.refresh(app)
            for item in discovered_children(app):
                try:
                    self.refresh(item)
                    role = item.get_role_name().lower()
                    if role not in ('frame', 'dialog', 'window', 'alert'):
                        continue
                    pid = item.get_process_id()
                    started, _ = process_identity(pid)
                    old = next((key for key, value in self.windows.items()
                                if value['item'] == item and value['pid'] == pid and value['started'] == started), None)
                    if old is None:
                        self.window_serial += 1
                        old = self.window_serial
                    live[old] = dict(item=item, pid=pid, started=started)
                    row = dict(pid=pid, window_id=old, started=started, title=item.get_name() or '', app_name=app.get_name() or '',
                               minimized=self.state(item, 'ICONIFIED'))
                    component = item.get_component_iface()
                    if component:
                        rect = component.get_extents(self.api.CoordType.SCREEN)
                        row['bounds'] = dict(x=rect.x, y=rect.y, width=rect.width, height=rect.height)
                    output.append(row)
                except Exception:
                    complete = False
                    continue
        self.windows = live
        return dict(windows=output, windows_complete=complete)

    def window_status(self, args):
        listed = self.list_windows()
        row = next((w for w in listed['windows'] if w['window_id'] == args['window_id']), None)
        if row:
            if row['pid'] != args['pid'] or row['started'] != args.get('expected_started', row['started']):
                refuse('TARGET_CHANGED', 'Window process identity changed.')
            return dict(row, exists=True)
        return dict(pid=args['pid'], window_id=args['window_id'], exists=False if listed['windows_complete'] else None)

    def close_window(self, args):
        if not args.get('expected_started') or 'expected_title' not in args:
            refuse('TARGET_REQUIRED', 'A fresh discovered window identity is required.')
        item = self.window(args)
        if item.get_name() != args['expected_title']:
            refuse('TARGET_CHANGED', 'Window title changed before close.')
        actions = [index for index, name in self.action_names(item) if name == 'close']
        self.tokens.clear()
        if len(actions) == 1:
            if not item.get_action_iface().do_action(actions[0]):
                raise RuntimeError('Close action outcome is unknown; inspect without replay.')
            return dict(close_requested=True, route='atspi_close')
        x11 = X11()
        try:
            self.window(args)
            x11.close_window(args['pid'], args['expected_title'])
            return dict(close_requested=True, route='ewmh_close')
        finally:
            x11.close()

    def window(self, args):
        self.list_windows()
        saved = self.windows.get(args['window_id'])
        if not saved or saved['pid'] != args['pid'] or saved['started'] != process_identity(args['pid'])[0]:
            refuse('TARGET_MISMATCH', 'The selected AT-SPI window no longer exists.')
        if args.get('expected_started') is not None and args['expected_started'] != saved['started']:
            refuse('TARGET_CHANGED', 'Approved process identity changed.')
        return saved['item']

    def describe(self, args):
        self.window(args)
        started, executable = process_identity(args['pid'])
        return dict(pid=args['pid'], started=started, path=executable, name=os.path.basename(executable))

    def action_names(self, item):
        action = item.get_action_iface()
        return [(i, action.get_action_name(i).lower()) for i in range(action.get_n_actions())] if action else []

    def snapshot_row(self, item, index, token, role_name=None, label=None):
        if role_name is None:
            self.refresh(item)
        role_name = role_name or item.get_role_name().lower()
        if role_name in ('', 'invalid', 'unknown'):
            raise RuntimeError('The accessible role could not be read.')
        states = item.get_state_set()
        state = lambda key: states.contains(getattr(self.api.StateType, key))
        actions = ['invoke'] if any(name in ('click', 'press', 'activate', 'jump')
                                   for _, name in self.action_names(item)) else []
        editable, text = item.get_editable_text_iface(), item.get_text_iface()
        if editable:
            actions.append('set_value')
        value = item.get_value_iface() if role_name == 'scroll bar' else None
        if value and state('EDITABLE'):
            actions.append('scroll')
        row = dict(element_index=index, element_token=token, role=ROLES.get(role_name, 'Group'),
                   label=(item.get_name() or '') if label is None else label, enabled=state('ENABLED'),
                   selected=state('SELECTED'), focused=state('FOCUSED'), actions=actions)
        if text and role_name in ('text', 'entry'):
            row['value'] = self.api.Text.get_text(text, 0, min(text.get_character_count(), 65536))
        component = item.get_component_iface()
        if component:
            rect = component.get_extents(self.api.CoordType.SCREEN)
            row['frame'] = dict(x=rect.x, y=rect.y, w=rect.width, h=rect.height)
        if value:
            row['value'] = str(value.get_current_value())
        return row

    def check_pending_focus(self, root):
        if getattr(self, 'pending_background', None) == root:
            self.pending_background = None
            if self.state(root, 'ACTIVE'):
                raise RuntimeError('INPUT_RESULT_UNKNOWN: background target acquired focus; inspect state.')

    def observe(self, args, selector=None):
        if args.get('include_screenshot'):
            refuse('SCREENSHOT_UNAVAILABLE', 'The AT-SPI adapter returns structured accessibility observations.')
        root = self.window(args)
        self.tokens.clear()
        self.snapshot += 1
        sid = 'atspi-%d' % self.snapshot
        maximum = min(500, max(1, args.get('max_elements', 500)))
        queue, rows, scanned, incomplete = deque(), [], 0, False
        started = process_identity(args['pid'])[0]

        def enqueue(item):
            nonlocal incomplete
            count = max(0, item.get_child_count())
            incomplete |= count > 500
            for index in range(min(500, count)):
                child = item.get_child_at_index(index)
                if child is None:
                    incomplete = True
                else:
                    queue.append(child)

        minimized = self.state(root, 'ICONIFIED')
        if not minimized:
            enqueue(root)
        while queue and len(rows) < maximum and scanned < 2000:
            item = queue.popleft()
            scanned += 1
            try:
                self.refresh(item)
                enqueue(item)
                role_name, label = item.get_role_name().lower(), item.get_name() or ''
                if selector:
                    role = ROLES.get(role_name, 'Group')
                    if role != selector['role'] or label != selector['label']:
                        continue
                token = sid + ':' + str(len(rows))
                row = self.snapshot_row(item, len(rows), token, role_name, label)
                self.tokens[token] = (item, args['pid'], args['window_id'], started)
                rows.append(row)
            except Exception:
                incomplete = True
        self.window(dict(args, expected_started=started))
        self.check_pending_focus(root)
        complete = not queue and not incomplete and not minimized
        return dict(pid=args['pid'], window_id=args['window_id'], snapshot_id=sid, elements=rows,
                    scope='selector' if selector else 'window', selector_scope=selector,
                    elements_complete=complete, truncated=bool(queue) or incomplete, minimized=minimized)

    def read_control(self, args):
        root = self.window(args)
        try:
            item = self.element(args, root, check_enabled=False)
        except Refusal as error:
            if error.code == 'TARGET_CHANGED':
                return self.observe(args)
            raise
        if self.state(root, 'ICONIFIED'):
            return self.observe(args)
        source = args['element_token']
        started = process_identity(args['pid'])[0]
        self.snapshot += 1
        sid = 'atspi-%d' % self.snapshot
        token = sid + ':0'
        try:
            row = self.snapshot_row(item, 0, token)
        except Exception:
            return self.observe(args)
        self.window(dict(args, expected_started=started))
        self.check_pending_focus(root)
        self.tokens.clear()
        self.tokens[token] = (item, args['pid'], args['window_id'], started)
        return dict(pid=args['pid'], window_id=args['window_id'], snapshot_id=sid, scope='control',
                    source_element_token=source, elements=[row], elements_complete=False, truncated=False)

    def element(self, args, root, check_enabled=True):
        saved = self.tokens.get(args.get('element_token'))
        if not saved or saved[1:] != (args['pid'], args['window_id'], process_identity(args['pid'])[0]):
            refuse('STALE_OBSERVATION', 'Observe the selected window again.')
        item = saved[0]
        current = item
        for _ in range(64):
            if current:
                self.refresh(current)
            if current == root:
                if check_enabled and not self.state(item, 'ENABLED'):
                    refuse('ELEMENT_UNAVAILABLE', 'The selected control is disabled.')
                return item
            current = current.get_parent() if current else None
            if current is None:
                break
        refuse('TARGET_CHANGED', 'The selected control left its window.')

    def act(self, name, args):
        if os.path.basename(process_identity(args['pid'])[1]).lower() in ('chrome', 'chromium', 'chromium-browser', 'msedge', 'firefox', 'firefox-bin'):
            refuse('BROWSER_CHANNEL_REQUIRED', 'Use browser_tabs, browser_observe and browser_action for browser pages; no native page input sent.')
        root = self.window(args)
        item = self.element(args, root)
        if self.state(root, 'ICONIFIED'):
            refuse('WINDOW_MINIMIZED', 'Silent actions do not restore minimized windows.')
        was_active = self.state(root, 'ACTIVE')
        if name == 'set_value':
            editable = item.get_editable_text_iface()
            if not editable:
                refuse('FILL_UNSUPPORTED', 'The control has no editable text interface.')
            if not editable.set_text_contents(args['value']):
                raise RuntimeError('INPUT_RESULT_UNKNOWN: AT-SPI text replacement was not confirmed.')
        elif name == 'scroll':
            value = item.get_value_iface()
            if not value or item.get_role_name().lower() != 'scroll bar' or not self.state(item, 'EDITABLE'):
                refuse('SCROLL_UNSUPPORTED', 'Select a writable native scroll bar.')
            vertical = args['direction'] in ('up', 'down')
            if not self.state(item, 'VERTICAL' if vertical else 'HORIZONTAL'):
                refuse('SCROLL_UNSUPPORTED', 'Scroll bar orientation does not match.')
            old, low, high = value.get_current_value(), value.get_minimum_value(), value.get_maximum_value()
            step = value.get_minimum_increment() if args.get('by', 'line') == 'line' else (high-low) * .8
            step = max(step, (high-low) / 100) * args.get('amount', 1)
            new = min(high, max(low, old + step * (1 if args['direction'] in ('down', 'right') else -1)))
            if not value.set_current_value(new):
                raise RuntimeError('INPUT_RESULT_UNKNOWN: AT-SPI scroll value was not confirmed.')
        else:
            candidates = [(i, label) for i, label in self.action_names(item) if label in ('click', 'press', 'activate', 'jump')]
            if not candidates:
                refuse('CLICK_UNSUPPORTED', 'The selected control exposes no semantic action.')
            if not item.get_action_iface().do_action(candidates[0][0]):
                raise RuntimeError('INPUT_RESULT_UNKNOWN: AT-SPI action was not confirmed.')
        if not was_active and self.state(root, 'ACTIVE'):
            raise RuntimeError('INPUT_RESULT_UNKNOWN: background target acquired focus; inspect before further input.')
        self.pending_background = None if was_active else root
        result = dict(route='native-atspi-' + name, effect='unverifiable', delivery=dict(mode='not_applicable'))
        if name == 'scroll':
            actual = value.get_current_value()
            result['nativeProof'] = dict(before=old, after=actual, moved=old != actual,
                                         targetRemainedBackground=not was_active and not self.state(root, 'ACTIVE'))
        return result

    def keyboard(self, name, args):
        root = self.window(args)
        item = self.element(args, root) if args.get('element_token') else None
        foreground = args.get('delivery_mode') == 'foreground'
        if foreground and args.get('allow_foreground') is not True:
            refuse('FOREGROUND_APPROVAL_REQUIRED', 'This operation has no foreground consent.')
        if not foreground and self.state(root, 'ICONIFIED'):
            refuse('WINDOW_MINIMIZED', 'Silent input does not restore minimized windows.')
        if name == 'type_text' and not foreground:
            if not item:
                focused, queue = [], [root]
                for _ in range(500):
                    if not queue:
                        break
                    candidate = queue.pop(0)
                    if self.state(candidate, 'FOCUSED') and candidate.get_editable_text_iface():
                        focused.append(candidate)
                    queue.extend(self.children(candidate))
                if len(focused) != 1:
                    refuse('background_unavailable', 'No unique editable current input field is exposed.')
                item = focused[0]
            editable, text = item.get_editable_text_iface(), item.get_text_iface()
            if not editable or not text:
                refuse('background_unavailable', 'No semantic caret insertion is available.')
            inserted = editable.insert_text(text.get_caret_offset(), args['text'], len(args['text'].encode('utf-8')))
            if not inserted:
                raise RuntimeError('INPUT_RESULT_UNKNOWN: text insertion was not confirmed.')
            return dict(route='native-atspi-insert', effect='unverifiable', delivery=dict(mode='background', delivered_count=1))
        if not foreground:
            x11 = X11()
            try:
                target = x11.exact_window(args['pid'], root.get_name() or '')
                count = x11.send(target, args['keys'] if name == 'hotkey' else [args['key']])
                return dict(route='native-x11-targeted-events', effect='unverifiable', delivery=dict(mode='background', delivered_count=count))
            finally:
                x11.close()
        if not self.state(root, 'ACTIVE'):
            refuse('foreground_unavailable', 'Activate this window first; compositor focus policy is not bypassed.')
        if item and not item.get_component_iface().grab_focus():
            refuse('foreground_unavailable', 'The selected control could not receive focus.')
        if not self.state(root, 'ACTIVE'):
            refuse('TARGET_CHANGED', 'The target lost foreground before keyboard input.')
        if name == 'type_text':
            result = self.api.generate_keyboard_event(0, args['text'], self.api.KeySynthType.STRING)
        else:
            x11 = X11()
            try:
                prepared = [x11.key(key)[0] for key in (args['keys'] if name == 'hotkey' else [args['key']])]
                pressed = []
                try:
                    for code in prepared:
                        pressed.append(code)
                        if not self.api.generate_keyboard_event(code, None, self.api.KeySynthType.PRESS):
                            raise RuntimeError('INPUT_RESULT_UNKNOWN: key press was not confirmed.')
                    result = True
                finally:
                    for code in reversed(pressed):
                        self.api.generate_keyboard_event(code, None, self.api.KeySynthType.RELEASE)
            finally:
                x11.close()
        if not result:
            raise RuntimeError('INPUT_RESULT_UNKNOWN: keyboard delivery was not confirmed.')
        return dict(route='native-atspi-keyboard', effect='unverifiable', delivery=dict(mode='foreground', delivered_count=1))

    def dispatch(self, name, args):
        if name == 'health_report':
            active = False
            if self.error is None:
                try:
                    active = self.api.get_desktop_count() > 0 and self.api.get_desktop(0) is not None
                except Exception:
                    pass
            return dict(platform='linux', engine='stillhand-native', overall='ok' if active else 'failed',
                        checks=[dict(name='platform_supported', status='pass'),
                                dict(name='session_active', status='pass' if active else 'fail'),
                                dict(name='ax_capability', status='pass' if active else 'fail')],
                        detail=self.error or ('AT-SPI desktop ready' if active else 'No AT-SPI desktop session'))
        if self.error:
            refuse('NATIVE_DEPENDENCY_MISSING', self.error)
        if name == 'list_windows':
            return self.list_windows()
        if name == 'describe_window':
            return self.describe(args)
        if name == 'get_window_status':
            return self.window_status(args)
        if name == 'close_window':
            return self.close_window(args)
        if name == 'get_control_state':
            return self.read_control(args)
        if name == 'get_target_state':
            return self.observe(args, args['selector_scope'])
        if name == 'get_window_state':
            return self.observe(args)
        if name in ('click', 'set_value', 'scroll'):
            return self.act(name, args)
        if name in ('press_key', 'hotkey', 'type_text'):
            return self.keyboard(name, args)
        refuse('CAPABILITY_UNAVAILABLE', 'Unknown native command.')


def main():
    engine = Desktop()
    for line in sys.stdin:
        identifier = None
        try:
            if len(line.encode('utf-8')) > 4 * 1024 * 1024:
                refuse('REQUEST_TOO_LARGE', 'Native request exceeds limit.')
            request = json.loads(line)
            identifier = request['id']
            response = dict(id=identifier, result=engine.dispatch(request['name'], request.get('args', {})))
        except Refusal as error:
            response = dict(id=identifier, code=error.code, error=str(error), refused=True)
        except Exception as error:
            response = dict(id=identifier, code='NATIVE_RESULT_UNKNOWN', error=str(error), refused=False)
        print(json.dumps(response, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
