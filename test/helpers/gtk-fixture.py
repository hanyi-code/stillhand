import json
import os
from pathlib import Path
import sys
import gi
gi.require_version('Gtk', '3.0')
gi.require_version('Atk', '1.0')
from gi.repository import Gtk, GLib, Atk

directory, title = Path(sys.argv[1]), sys.argv[2]
back, front = Gtk.Window(title=title), Gtk.Window(title=title + ' front')
box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=8)
back.add(box)
counter, entry = Gtk.Button(label='Counter'), Gtk.Entry()
counter.get_accessible().set_name('Counter')
entry.get_accessible().set_name('Input')
adjustment = Gtk.Adjustment(value=0, lower=0, upper=100, step_increment=1, page_increment=10, page_size=1)
scroll = Gtk.Scrollbar(orientation=Gtk.Orientation.VERTICAL, adjustment=adjustment)
scroll.get_accessible().set_name('Scroll meter')
for widget in [counter, entry, scroll]:
    box.pack_start(widget, True, True, 0)
front.add(Gtk.Label(label='Foreground fixture'))
clicks, keys = 0, 0

def click(_):
    global clicks
    clicks += 1

def key(_, event):
    global keys
    if event.keyval == 0xffc4:
        keys += 1

def tick():
    if (directory / 'exit').exists():
        Gtk.main_quit()
        return False
    state = dict(pid=os.getpid(), clicks=clicks, keys=keys, value=entry.get_text(),
                 scroll=adjustment.get_value(), scroll_editable=scroll.get_accessible().ref_state_set().contains_state(Atk.StateType.EDITABLE),
                 back_active=back.is_active(), front_active=front.is_active())
    temporary = directory / 'state.tmp'
    temporary.write_text(json.dumps(state), encoding='utf-8')
    temporary.replace(directory / 'state.json')
    return True

counter.connect('clicked', click)
back.connect('key-press-event', key)
back.set_default_size(360, 300)
front.set_default_size(360, 200)
back.show_all()
front.show_all()
GLib.idle_add(front.present)
GLib.timeout_add(50, tick)
Gtk.main()
