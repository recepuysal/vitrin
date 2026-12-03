#!/usr/bin/env python3
# Vitrin TV kutusu: fare imleci 2 saniye kıpırdamazsa bütün ekranda gizlenir, oynatınca geri gelir
# (telefon kumandasının dokunmatik yüzeyi için). XFixes ile; ek paket gerekmez.
import ctypes, time, sys

X = ctypes.cdll.LoadLibrary("libX11.so.6")
XF = ctypes.cdll.LoadLibrary("libXfixes.so.3")
X.XOpenDisplay.restype = ctypes.c_void_p
X.XDefaultRootWindow.restype = ctypes.c_ulong
X.XDefaultRootWindow.argtypes = [ctypes.c_void_p]
X.XFlush.argtypes = [ctypes.c_void_p]
X.XQueryPointer.argtypes = [ctypes.c_void_p, ctypes.c_ulong] + [ctypes.c_void_p] * 7
XF.XFixesHideCursor.argtypes = XF.XFixesShowCursor.argtypes = [ctypes.c_void_p, ctypes.c_ulong]

d = X.XOpenDisplay(None)
if not d:
    sys.exit("ekran yok")
root = X.XDefaultRootWindow(d)
w, r = ctypes.c_ulong(), ctypes.c_ulong()
rx, ry, wx, wy, m = (ctypes.c_int() for _ in range(5))

def pos():
    X.XQueryPointer(d, root, ctypes.byref(w), ctypes.byref(r), ctypes.byref(rx), ctypes.byref(ry),
                    ctypes.byref(wx), ctypes.byref(wy), ctypes.byref(m))
    return rx.value, ry.value

last, moved, hidden = pos(), time.time(), False
while True:
    time.sleep(0.25)
    p = pos()
    if p != last:
        last, moved = p, time.time()
        if hidden:
            XF.XFixesShowCursor(d, root); X.XFlush(d); hidden = False
    elif not hidden and time.time() - moved > 2:
        XF.XFixesHideCursor(d, root); X.XFlush(d); hidden = True
