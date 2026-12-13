"""
تولید آیکون‌های اندروید از `APP ICONE.png`.

⚠️ چرا نسخهٔ قبل «بریده» دیده می‌شد
────────────────────────────────────
آیکون آداپتیو اندروید یک لایهٔ ۱۰۸dp است که لانچر فقط **۷۲dp مرکزی** آن را
نشان می‌دهد؛ یعنی ۱۷٪ از هر طرف بریده می‌شود (و با ماسک دایره‌ای حتی کمی
بیشتر). نسخهٔ قبل foreground را در ۹۰٪ اندازه می‌ساخت، پس محتوای تصویر
(کتاب پایین، کرهٔ بالا) دقیقاً در همان ناحیهٔ بریده‌شده می‌نشست.

راه‌حل این نسخه
───────────────
  • **foreground**: هنر ۶۲٪ اندازه، وسط‌چین. ۶۲٪ < ۶۶٫۷٪ ⇒ حتی با ماسک
    دایره‌ای هم هیچ‌چیز از محتوا بریده نمی‌شود.
  • پشت آن، یک **پس‌زمینهٔ تمام‌صفحهٔ محو** از خودِ تصویر (scale + blur)
    می‌نشیند تا آیکون «برچسب کوچک روی رنگ تخت» به‌نظر نرسد و لبهٔ ماسک
    لانچر فقط روی همین زمینهٔ محو بیفتد.
  • **icon.png** (legacy): همان ترکیب، تمام‌صفحه و بدون آلفا.
  • **splash**: هنر ۸۸٪ روی زمینهٔ شفاف — اسپلش ماسک نمی‌شود، پس نیازی به
    حاشیهٔ امن ندارد.

اجرا:  python mobile/scripts/generate-icons.py
"""

from PIL import Image, ImageDraw, ImageFilter

SRC = "APP ICONE.png"
OUT = "mobile/assets"
SIZE = 1024

# سهم هنر از بوم foreground. سقف تئوری ۶۶٫۷٪ است (۷۲/۱۰۸)؛ ۶۲٪ حاشیهٔ امن
# برای ماسک دایره‌ای و گوشه‌های گردِ برخی لانچرها می‌گذارد.
FOREGROUND_RATIO = 0.62
# هنر روی اسپلش (بدون ماسک) می‌تواند بزرگ‌تر باشد
SPLASH_RATIO = 0.88


def content_bbox(im: Image.Image):
    """کادر بخش غیرسفید تصویر (خودِ مربع گرد)."""
    px = im.load()
    w, h = im.size
    minx, miny, maxx, maxy = w, h, 0, 0
    step = 2
    for y in range(0, h, step):
        for x in range(0, w, step):
            r, g, b = px[x, y][:3]
            if min(r, g, b) < 244:
                if x < minx:
                    minx = x
                if y < miny:
                    miny = y
                if x > maxx:
                    maxx = x
                if y > maxy:
                    maxy = y
    return minx, miny, maxx + 1, maxy + 1


def squircle_mask(size: int, radius_ratio: float = 0.225) -> Image.Image:
    """ماسک مستطیل‌گرد با لبهٔ نرم — قاب سفید گوشه‌ها را حذف می‌کند."""
    scale = 4
    m = Image.new("L", (size * scale, size * scale), 0)
    d = ImageDraw.Draw(m)
    r = int(size * scale * radius_ratio)
    d.rounded_rectangle((0, 0, size * scale - 1, size * scale - 1), radius=r, fill=255)
    m = m.resize((size, size), Image.LANCZOS)
    return m.filter(ImageFilter.GaussianBlur(1.2))


def blurred_backdrop(art: Image.Image) -> Image.Image:
    """
    پس‌زمینهٔ تمام‌صفحه از خودِ تصویر.

    هنر کمی بزرگ‌تر از بوم رندر می‌شود تا لبه‌های blur «کشیده» نشوند، بعد
    به‌اندازهٔ بوم برگردانده و محو می‌شود. در آخر کمی تیره می‌شود تا هنر
    واضح روی آن بنشیند.
    """
    zoom = int(SIZE * 1.25)
    big = art.resize((zoom, zoom), Image.LANCZOS)
    off = (zoom - SIZE) // 2
    base = big.crop((off, off, off + SIZE, off + SIZE))
    base = base.filter(ImageFilter.GaussianBlur(radius=SIZE * 0.075))

    # تیره‌کردن ملایم (۹۰٪) برای کنتراست
    dark = Image.new("RGB", (SIZE, SIZE), (0, 0, 0))
    return Image.blend(base, dark, 0.10)


def centered_art(art: Image.Image, ratio: float, shadow: bool = True) -> Image.Image:
    """هنر با اندازهٔ `ratio` از بوم، وسط‌چین، با سایهٔ نرم زیر آن."""
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    side = int(SIZE * ratio)
    piece = art.resize((side, side), Image.LANCZOS)
    mask = squircle_mask(side)
    off = (SIZE - side) // 2

    if shadow:
        sh = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
        d = ImageDraw.Draw(sh)
        pad = int(side * 0.035)
        d.rounded_rectangle(
            (off, off + pad, off + side, off + side + pad),
            radius=int(side * 0.225),
            fill=(0, 0, 0, 120),
        )
        sh = sh.filter(ImageFilter.GaussianBlur(radius=SIZE * 0.018))
        canvas = Image.alpha_composite(canvas, sh)

    canvas.paste(piece, (off, off), mask)
    return canvas


def main() -> None:
    src = Image.open(SRC).convert("RGB")
    box = content_bbox(src)
    art = src.crop(box)
    # حذف سایه/قاب تیرهٔ دور مربع گرد
    inset = int(min(art.size) * 0.032)
    art = art.crop((inset, inset, art.size[0] - inset, art.size[1] - inset))

    backdrop = blurred_backdrop(art)
    composed = Image.alpha_composite(
        backdrop.convert("RGBA"), centered_art(art, FOREGROUND_RATIO)
    )

    # ── icon (legacy + استور): تمام‌صفحه، بدون آلفا ──────────────────
    composed.convert("RGB").save(f"{OUT}/icon.png", optimize=True)

    # ── foreground آداپتیو: همان تصویر تمام‌صفحه ────────────────────
    # ⚠️ عمداً تمام‌صفحه است: لانچر فقط ۶۶٪ مرکزی را نشان می‌دهد و آن ناحیه
    # اکنون فقط «زمینهٔ محو» است، نه محتوای آیکون.
    composed.save(f"{OUT}/android-icon-foreground.png", optimize=True)

    # ── background آداپتیو: رنگ تخت هم‌خانواده (پشت foreground پنهان است) ──
    small = backdrop.resize((1, 1), Image.LANCZOS).getpixel((0, 0))
    Image.new("RGB", (SIZE, SIZE), small).save(
        f"{OUT}/android-icon-background.png", optimize=True
    )
    hex_bg = "#%02X%02X%02X" % small

    # ── splash: بدون ماسک لانچر، پس بزرگ‌تر و بدون زمینه ─────────────
    splash = centered_art(art, SPLASH_RATIO, shadow=False)
    splash.save(f"{OUT}/splash-icon.png", optimize=True)

    # ── favicon ─────────────────────────────────────────────────────
    composed.convert("RGB").resize((64, 64), Image.LANCZOS).save(
        f"{OUT}/favicon.png", optimize=True
    )

    print(f"icons generated from {SRC}")
    print(f"  content box      : {box}")
    print(f"  foreground ratio : {FOREGROUND_RATIO} (launcher keeps central 0.667)")
    print(f"  adaptive bg color: {hex_bg}")


if __name__ == "__main__":
    main()
