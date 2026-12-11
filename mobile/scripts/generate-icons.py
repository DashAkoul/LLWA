"""
تولید آیکون‌های اندروید از `APP ICONE.png`.

مشکل نسخهٔ قبل: تصویر منبع یک مربع گرد با گوشه‌های **سفید** است. اگر همان
به‌عنوان icon/foreground استفاده شود، لانچر یک قاب سفید داخل آیکون نشان
می‌دهد (و در برخی لانچرها گوشه‌های سیاه).

راه‌حل:
  • قاب مربع گرد با یک ماسک مستطیل‌گرد بریده می‌شود (نه با حذف سفیدی،
    وگرنه حباب سفید لوگو هم پاک می‌شد).
  • background → گرادیان تمام‌صفحه از رنگ‌های خودِ تصویر.
  • foreground → همان هنر، کمی کوچک‌تر، روی زمینهٔ شفاف. لبه‌هایش بیرون
    از ناحیهٔ دیده‌شدن ماسک لانچر می‌افتند، پس قاب دیده نمی‌شود.
  • icon → ترکیب بدون کانال آلفا.

اجرا:  python mobile/scripts/generate-icons.py
"""

from PIL import Image, ImageDraw, ImageFilter

SRC = "APP ICONE.png"
OUT = "mobile/assets"
SIZE = 1024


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


def gradient_from(art: Image.Image) -> Image.Image:
    """گرادیان دوانتهای از چهار گوشهٔ داخلی تصویر."""
    w, h = art.size
    ix, iy = int(w * 0.18), int(h * 0.18)
    pts = [(ix, iy), (w - ix, iy), (ix, h - iy), (w - ix, h - iy)]
    colors = [art.getpixel(p) for p in pts]
    small = Image.new("RGB", (2, 2))
    for i, c in enumerate(colors):
        small.putpixel((i % 2, i // 2), c)
    return small.resize((SIZE, SIZE), Image.LANCZOS)


def squircle_mask(size: int, radius_ratio: float = 0.16) -> Image.Image:
    """ماسک مستطیل‌گرد با لبهٔ نرم — قاب سفید گوشه‌ها را حذف می‌کند."""
    scale = 4
    m = Image.new("L", (size * scale, size * scale), 0)
    d = ImageDraw.Draw(m)
    r = int(size * scale * radius_ratio)
    d.rounded_rectangle((0, 0, size * scale - 1, size * scale - 1), radius=r, fill=255)
    m = m.resize((size, size), Image.LANCZOS)
    return m.filter(ImageFilter.GaussianBlur(1.2))


def main() -> None:
    src = Image.open(SRC).convert("RGB")
    box = content_bbox(src)
    art = src.crop(box)
    # حذف سایه/قاب تیرهٔ دور مربع گرد
    inset = int(min(art.size) * 0.032)
    art = art.crop((inset, inset, art.size[0] - inset, art.size[1] - inset))

    bg = gradient_from(art)

    art_full = art.resize((SIZE, SIZE), Image.LANCZOS)
    mask_full = squircle_mask(SIZE)

    # icon: تمام‌صفحه، بدون آلفا (گوشه‌ها با گرادیان پر می‌شوند)
    icon = bg.copy()
    icon.paste(art_full, (0, 0), mask_full)
    icon.convert("RGB").save(f"{OUT}/icon.png", optimize=True)

    # foreground: ۹۰٪ اندازه، لبه‌ها بیرون از ماسک لانچر
    fg_size = int(SIZE * 0.90)
    fg_art = art.resize((fg_size, fg_size), Image.LANCZOS)
    fg_mask = squircle_mask(fg_size)
    fg = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    off = (SIZE - fg_size) // 2
    fg.paste(fg_art, (off, off), fg_mask)
    fg.save(f"{OUT}/android-icon-foreground.png", optimize=True)

    # splash: همان آیکون با گوشه‌های شفاف روی پس‌زمینهٔ تیرهٔ اسپلش
    splash = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    splash.paste(art_full, (0, 0), mask_full)
    splash.save(f"{OUT}/splash-icon.png", optimize=True)

    bg.save(f"{OUT}/android-icon-background.png", optimize=True)
    icon.resize((64, 64), Image.LANCZOS).save(f"{OUT}/favicon.png", optimize=True)

    print("icons generated from", SRC, "content box", box)


if __name__ == "__main__":
    main()
