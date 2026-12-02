#!/usr/bin/env python3
# Vitrin TV: telefondan gelen fare/klavye komutlarını ekrana uygular (X11 XTest).
# Her satır bir komut:  m dx dy | c düğme | s adım | k TuşAdı | t metin
import ctypes, sys

X = ctypes.cdll.LoadLibrary("libX11.so.6")
T = ctypes.cdll.LoadLibrary("libXtst.so.6")
X.XOpenDisplay.restype = ctypes.c_void_p
X.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
X.XStringToKeysym.restype = ctypes.c_ulong
X.XStringToKeysym.argtypes = [ctypes.c_char_p]
X.XFlush.argtypes = [ctypes.c_void_p]
for f in ("XTestFakeRelativeMotionEvent", "XTestFakeButtonEvent", "XTestFakeKeyEvent"):
    getattr(T, f).argtypes = None
d = ctypes.c_void_p(X.XOpenDisplay(None))
if not d.value:
    sys.exit("ekran yok")

def key(sym, shift=False):
    ks = X.XStringToKeysym(sym.encode())
    if not ks:
        return
    kc = X.XKeysymToKeycode(d, ks)
    if not kc:
        return
    sh = X.XKeysymToKeycode(d, X.XStringToKeysym(b"Shift_L")) if shift else 0
    if sh: T.XTestFakeKeyEvent(d, sh, 1, 0)
    T.XTestFakeKeyEvent(d, kc, 1, 0)
    T.XTestFakeKeyEvent(d, kc, 0, 0)
    if sh: T.XTestFakeKeyEvent(d, sh, 0, 0)

def text(s):
    for ch in s:
        if ch == " ": key("space")
        elif ch.isascii() and ch.isalnum(): key(ch.lower(), ch.isupper())
        else:
            # Türkçe ve diğer harfler: Unicode keysym (U+XXXX)
            key("U%04X" % ord(ch))

for line in sys.stdin:
    p = line.rstrip("\n").split(" ", 2)
    try:
        if p[0] == "m":
            T.XTestFakeRelativeMotionEvent(d, int(p[1]), int(p[2]), 0)
        elif p[0] == "c":
            b = int(p[1]); T.XTestFakeButtonEvent(d, b, 1, 0); T.XTestFakeButtonEvent(d, b, 0, 0)
        elif p[0] == "s":
            n = int(p[1]); b = 4 if n < 0 else 5
            for _ in range(min(abs(n), 15)):
                T.XTestFakeButtonEvent(d, b, 1, 0); T.XTestFakeButtonEvent(d, b, 0, 0)
        elif p[0] == "k":
            key(p[1])
        elif p[0] == "t":
            text(line[2:].rstrip("\n"))
        X.XFlush(d)
    except Exception as e:
        print("hata", e, file=sys.stderr)
