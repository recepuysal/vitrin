#!/usr/bin/env python3
# Vitrin TV: ayrı bir tarayıcı penceresi açıkken kumandanın Ana sayfa tuşunu yakalar.
# Tuşa basılınca "home" yazıp çıkar; sunucu pencereyi kapatıp Vitrin'e döner.
import ctypes, sys

X = ctypes.cdll.LoadLibrary("libX11.so.6")
X.XOpenDisplay.restype = ctypes.c_void_p
X.XDefaultRootWindow.restype = ctypes.c_ulong
X.XDefaultRootWindow.argtypes = [ctypes.c_void_p]
X.XStringToKeysym.restype = ctypes.c_ulong
X.XStringToKeysym.argtypes = [ctypes.c_char_p]
X.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
X.XGrabKey.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_uint, ctypes.c_ulong, ctypes.c_int, ctypes.c_int, ctypes.c_int]
X.XNextEvent.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
X.XSync.argtypes = [ctypes.c_void_p, ctypes.c_int]

d = X.XOpenDisplay(None)
if not d:
    sys.exit("ekran yok")
root = X.XDefaultRootWindow(d)
kc = X.XKeysymToKeycode(d, X.XStringToKeysym(b"Home"))
# yalnızca değiştirici tuşsuz Home (Caps/NumLock açıkken de); AnyModifier xfwm4'un Ctrl+Alt+Home kısayoluyla çakışıyor
for mods in (0, 2, 16, 18):
    X.XGrabKey(d, kc, mods, root, 0, 1, 1)   # GrabModeAsync
X.XSync(d, 0)

KeyPress = 2
ev = (ctypes.c_long * 24)()
while True:
    X.XNextEvent(d, ctypes.byref(ev))
    if ctypes.cast(ev, ctypes.POINTER(ctypes.c_int))[0] == KeyPress:
        print("home", flush=True)
        break
