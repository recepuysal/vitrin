#!/usr/bin/env python3
# Vitrin TV kutusu: odak bekçisi. Ekranda Vitrin, oynatıcı (mpv) ya da Vitrin'in dış sayfa penceresi dışında
# bir pencere (dosya yöneticisi, ayar penceresi, tarayıcı vb.) öne çıkarsa onu kapatıp Vitrin'e döner;
# yoksa kumanda tuşları o pencereye gider, uygulama "donmuş" görünür. Masaüstü ve panel dokunulmaz.
import ctypes, time, sys, os

X = ctypes.cdll.LoadLibrary("libX11.so.6")
X.XOpenDisplay.restype = ctypes.c_void_p
X.XDefaultRootWindow.restype = ctypes.c_ulong; X.XDefaultRootWindow.argtypes = [ctypes.c_void_p]
X.XInternAtom.restype = ctypes.c_ulong; X.XInternAtom.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_int]
X.XGetWindowProperty.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_long, ctypes.c_long, ctypes.c_int, ctypes.c_ulong,
                                 ctypes.POINTER(ctypes.c_ulong), ctypes.POINTER(ctypes.c_int), ctypes.POINTER(ctypes.c_ulong), ctypes.POINTER(ctypes.c_ulong), ctypes.POINTER(ctypes.c_void_p)]
X.XFree.argtypes = [ctypes.c_void_p]
X.XFlush.argtypes = [ctypes.c_void_p]
X.XSetErrorHandler.argtypes = [ctypes.c_void_p]
ERR = ctypes.CFUNCTYPE(ctypes.c_int, ctypes.c_void_p, ctypes.c_void_p)(lambda d, e: 0)   # kapanan pencere hatası çökertmesin
X.XSetErrorHandler(ctypes.cast(ERR, ctypes.c_void_p))

d = X.XOpenDisplay(None)
if not d: sys.exit("ekran yok")
root = X.XDefaultRootWindow(d)
A = lambda n: X.XInternAtom(d, n, 0)
ACTIVE, CLIENTS, CLASS, CLOSE = A(b"_NET_ACTIVE_WINDOW"), A(b"_NET_CLIENT_LIST"), A(b"WM_CLASS"), A(b"_NET_CLOSE_WINDOW")
ANY = 0

def prop(win, atom, n=1024):
    t, f, cnt, rest, data = ctypes.c_ulong(), ctypes.c_int(), ctypes.c_ulong(), ctypes.c_ulong(), ctypes.c_void_p()
    if X.XGetWindowProperty(d, win, atom, 0, n, 0, ANY, ctypes.byref(t), ctypes.byref(f), ctypes.byref(cnt), ctypes.byref(rest), ctypes.byref(data)) != 0 or not data.value:
        return None, 0, 0
    return data, f.value, cnt.value

def windows(atom):
    data, f, cnt = prop(root, atom)
    if not data: return []
    arr = ctypes.cast(data, ctypes.POINTER(ctypes.c_ulong)); out = [arr[i] for i in range(cnt)]; X.XFree(data); return out

def wclass(win):
    data, f, cnt = prop(win, CLASS)
    if not data: return ""
    s = ctypes.string_at(data, cnt).replace(b"\0", b" ").decode("utf8", "replace").strip().lower(); X.XFree(data); return s

class Ev(ctypes.Structure):
    _fields_ = [("type", ctypes.c_int), ("serial", ctypes.c_ulong), ("send_event", ctypes.c_int), ("display", ctypes.c_void_p),
                ("window", ctypes.c_ulong), ("message_type", ctypes.c_ulong), ("format", ctypes.c_int), ("data", ctypes.c_long * 5)]
X.XSendEvent.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int, ctypes.c_long, ctypes.c_void_p]
def send(win, atom, *vals):
    e = Ev(); e.type = 33; e.window = win; e.message_type = atom; e.format = 32
    for i, v in enumerate(vals): e.data[i] = v
    X.XSendEvent(d, root, 0, (1 << 20) | (1 << 19), ctypes.byref(e)); X.XFlush(d)

X.XSetInputFocus.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int, ctypes.c_ulong]
def give(win):
    # pencere yöneticisinden iste, ayrıca klavye odağını doğrudan ver (oynatıcı kapanınca odak boşta kalıyor, istek yok sayılıyor)
    send(win, ACTIVE, 2, 0); X.XSetInputFocus(d, win, 1, 0); X.XFlush(d)

STATE, ABOVE = A(b"_NET_WM_STATE"), A(b"_NET_WM_STATE_ABOVE")
def above(win, on):
    # Vitrin penceresi kenar boşluğu için hep üstte; oynatıcı açıkken üstten indir, kapanınca geri al
    send(win, STATE, 1 if on else 0, ABOVE, 0, 2)
player_was = False

# kumandadaki Prime Video tuşu (udev ile XF86Launch1'e çevrildi) → kulaklığı bağla / ayır
import urllib.request
X.XStringToKeysym.restype = ctypes.c_ulong; X.XStringToKeysym.argtypes = [ctypes.c_char_p]
X.XKeysymToKeycode.restype = ctypes.c_ubyte; X.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
X.XGrabKey.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_uint, ctypes.c_ulong, ctypes.c_int, ctypes.c_int, ctypes.c_int]
X.XPending.argtypes = [ctypes.c_void_p]; X.XNextEvent.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
HPKEY = X.XKeysymToKeycode(d, X.XStringToKeysym(b"XF86Launch1"))
if HPKEY: X.XGrabKey(d, HPKEY, 1 << 15, root, 0, 1, 1); X.XFlush(d)
evbuf = ctypes.create_string_buffer(256)
def keys():
    while X.XPending(d):
        X.XNextEvent(d, evbuf)
        if ctypes.c_int.from_buffer(evbuf).value == 2:   # KeyPress
            try: urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8790/_linux/kulaklik", method="POST"), timeout=3)
            except Exception as e: print("kulaklık tuşu:", e, flush=True)

OK = ("electron", "vitrin", "mpv", "xfce4-panel", "xfdesktop", "xfce4-notifyd", "wrapper")
since = {}
tick = 0
while True:
    time.sleep(0.2); keys()
    tick += 1
    if tick % 5: continue
    act = windows(ACTIVE); act = act[0] if act else 0
    cls = [(w, wclass(w)) for w in windows(CLIENTS)]
    vitrin = [w for w, k in cls if "electron" in k or "vitrin" in k]
    if not vitrin: continue
    # oynatıcı açıkken hiç karışma (Vitrin öne alınırsa video arkada kalır)
    mpvw = [w for w, k in cls if "mpv" in k]
    if mpvw:
        if not player_was:
            for v in vitrin: above(v, False)
            time.sleep(0.2); send(mpvw[-1], ACTIVE, 2, 0); player_was = True
        since.clear(); continue
    if player_was:
        for v in vitrin: above(v, True)
        give(vitrin[0]); player_was = False
    if os.system("pgrep -x mpv >/dev/null") == 0: since.clear(); continue
    c = wclass(act) if act else ""
    if act and c and not any(k in c for k in OK):
        # yabancı pencere öndeyse 3 sn sonra kapat (biri bilerek açtıysa kısa bir süre görünür)
        t0 = since.setdefault(act, time.time())
        if time.time() - t0 > 3:
            print("kapatıldı:", c, flush=True)
            send(act, CLOSE, 0, 2); time.sleep(0.4); give(vitrin[0]); since.pop(act, None)
    elif not act or "xfdesktop" in c or "xfce4-panel" in c:
        # odak masaüstüne/panele kaydıysa Vitrin'e geri ver
        t0 = since.setdefault("bos", time.time())
        if time.time() - t0 > 1: give(vitrin[0]); since.pop("bos", None)
    else:
        since.pop("bos", None)
