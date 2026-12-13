"""
تولید آیکون‌های اندروید از `APP ICONE.png`.

⚠️ چرا نسخه‌های قبلی روی گوشی «بریده» دیده می‌شدند
──────────────────────────────────────────────────
آیکون آداپتیو اندروید یک لایهٔ ۱۰۸dp است و لانچر فقط **۷۲dp مرکزی** آن را
نشان می‌دهد (۶۶٫۷٪)؛ ۱۶٫۷٪ از هر طرف بیرون از ماسک می‌ماند. دو اشتباه
پشت‌سرهم رخ داده بود:

  ۱. `foreground` همان تصویر **تمام‌صفحه** بود. هرچه هم که هنر داخلش کوچک
     می‌شد، لایهٔ پس‌زمینهٔ محو تا لبهٔ ۱۰۸dp ادامه داشت و لبهٔ سختِ مربعِ
     گردِ هنر دقیقاً روی مرز ماسک می‌افتاد → «نصفه و نیمه».
  ۲. لبهٔ هنر **سخت** بود (blur ۱٫۲px). با ماسک دایره‌ای، گوشه‌های مربع گرد
     با یک خط تیز بریده می‌شد.

راه‌حل این نسخه — سه قاعده
──────────────────────────
  • **background**: گرادیانِ نرمِ تمام‌صفحه، از خود پالت تصویر (کوچک‌کردن به
    ۴×۴ و بزرگ‌کردن با BICUBIC). هیچ لبه‌ای ندارد، پس هر ماسکی رویش بیفتد
    چیزی «بریده» به‌نظر نمی‌رسد. (کوچک‌کردن به ۴×۴ «شبحِ» محتوای تصویر را
    هم پاک می‌کند — برخلاف blur که کره و کتاب را به‌صورت لکه نشان می‌داد.)
  • **foreground**: فقط هنر، در ۶۰٪ بوم، وسط‌چین، و لبه‌اش **محو** می‌شود
    (feather). بیرون از هنر کاملاً شفاف است. پس نه لبهٔ سختی هست که بریده
    شود، نه محتوایی بیرون از پنجرهٔ ۶۶٫۷٪ می‌نشیند.
  • **monochrome**: همان شکلِ ساده در ۵۸٪ — اندروید ۱۳+ خودش رنگ می‌دهد.

نکتهٔ هندسی: محتوای تصویر (کتاب، LLWA، کره) تا لبهٔ هنر می‌رود. با هنر در
۶۰٪، پایینِ کتاب ۳۰٪ از مرکز فاصله دارد و پنجرهٔ ماسک شعاع ۳۳٫۳٪ دارد؛ پس
حتی با ماسک **دایره‌ای** هم هیچ بخشی از محتوا بریده نمی‌شود. فقط چهار گوشهٔ
گردِ هنر — که فقط گرادیان‌اند — نرم محو می‌شوند.

اجرا:  python mobile/scripts/generate-icons.py
"""

from PIL import Image, ImageDraw, ImageFilter

SRC = "APP ICONE.png"
OUT = "mobile/assets"
SIZE = 1024

# سهم هنر از بوم foreground.
#
# ⚠️ سقفِ واقعی ۵۴٪ است، نه ۶۶٫۷٪. پنجرهٔ ۶۶٫۷٪ یک **دایره** است؛ مربعی که
# کامل داخل دایره بگنجد حداکثر ۶۶٫۷٪ × ۰٫۷۰۷ ≈ ۴۷٪ است. با ۶۲٪ (نسخهٔ قبل)
# پایینِ کتاب با ماسک دایره‌ای بریده می‌شد — همان چیزی که کاربر دید. ۵۴٪
# تعادلِ «بزرگ دیده شود» و «در هیچ ماسکی بریده نشود» است.
FOREGROUND_RATIO = 0.54
# آیکون legacy ماسک نمی‌شود، پس می‌تواند بزرگ‌تر باشد
LEGACY_RATIO = 0.86
# اسپلش هم ماسک نمی‌شود
SPLASH_RATIO = 0.88
# پهنای نرم‌شدن لبه، نسبت به ضلع هنر
FEATHER_RATIO = 0.12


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
    """ماسک مستطیل‌گرد با لبهٔ نرم."""
    scale = 4
    m = Image.new("L", (size * scale, size * scale), 0)
    d = ImageDraw.Draw(m)
    r = int(size * scale * radius_ratio)
    d.rounded_rectangle((0, 0, size * scale - 1, size * scale - 1), radius=r, fill=255)
    return m.resize((size, size), Image.LANCZOS)


def masked_art(art: Image.Image) -> Image.Image:
    """
    هنر در اندازهٔ بوم با گوشه‌های شفاف.

    ⚠️ قبل از هر میانگین‌گیری روی تصویر لازم است: خودِ فایل مبدأ بیرون از
    مربع گرد **سفید** است. اگر میانگین با آن سفید گرفته شود، پالت پس‌زمینه
    روشن می‌شود و یک «حلقهٔ روشن» دور هنر می‌ماند — همان چیزی که در نسخهٔ
    قبل لبهٔ آیکون را مصنوعی نشان می‌داد.
    """
    piece = art.resize((SIZE, SIZE), Image.LANCZOS).convert("RGBA")
    piece.putalpha(squircle_mask(SIZE).filter(ImageFilter.GaussianBlur(1.5)))
    return piece


def smooth_gradient(masked: Image.Image) -> Image.Image:
    """
    گرادیانِ نرمِ تمام‌صفحه از پالت تصویر (بدون سفیدِ گوشه‌ها).

    چرا ۴×۴؟ چون هر کوچک‌تر، رنگ‌ها به خاکستری می‌روند؛ هر بزرگ‌تر، «شبحِ»
    محتوا (کره/کتاب) به‌صورت لکه در پس‌زمینه دیده می‌شود. ۴×۴ فقط توزیع
    رنگ را نگه می‌دارد و لبهٔ هنر را با زمینه یکی می‌کند.
    """
    tiny = masked.convert("RGB").resize((4, 4), Image.LANCZOS)
    return tiny.resize((SIZE, SIZE), Image.BICUBIC)


def feathered_art(art: Image.Image, ratio: float) -> Image.Image:
    """
    هنر با اندازهٔ `ratio` از بوم، وسط‌چین، با لبهٔ محو.

    لبهٔ محو کلید ماجراست: هر ماسکی که لانچر بگذارد (دایره، مربع گرد،
    تیزگوشه) روی یک گذارِ نرم می‌افتد، نه روی یک خط سخت.
    """
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    side = int(SIZE * ratio)
    piece = art.resize((side, side), Image.LANCZOS).convert("RGBA")

    feather = max(2, int(side * FEATHER_RATIO))
    mask = squircle_mask(side).filter(ImageFilter.GaussianBlur(radius=feather))

    # آلفای اصلی تصویر (اگر داشت) × ماسک نرم
    piece.putalpha(Image.composite(piece.split()[-1], Image.new("L", (side, side), 0), mask))

    off = (SIZE - side) // 2
    canvas.paste(piece, (off, off), piece)
    return canvas


def monochrome(ratio: float = 0.58) -> Image.Image:
    """شکلِ سادهٔ تک‌رنگ برای آیکون‌های themed اندروید ۱۳+."""
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    side = int(SIZE * ratio)
    mask = squircle_mask(side, 0.24).filter(ImageFilter.GaussianBlur(radius=max(2, side // 90)))
    shape = Image.new("RGBA", (side, side), (255, 255, 255, 255))
    off = (SIZE - side) // 2
    canvas.paste(shape, (off, off), mask)
    return canvas


def legacy_art(art: Image.Image, ratio: float) -> Image.Image:
    """آیکون legacy/استور: تمام‌صفحه و بدون آلفا (ماسک نمی‌شود)."""
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    side = int(SIZE * ratio)
    piece = art.resize((side, side), Image.LANCZOS)
    mask = squircle_mask(side).filter(ImageFilter.GaussianBlur(radius=1.5))
    off = (SIZE - side) // 2
    canvas.paste(piece, (off, off), mask)
    return canvas


def main() -> None:
    src = Image.open(SRC).convert("RGB")
    box = content_bbox(src)
    art = src.crop(box)
    # حذف سایه/قاب تیرهٔ دور مربع گرد
    inset = int(min(art.size) * 0.032)
    art = art.crop((inset, inset, art.size[0] - inset, art.size[1] - inset))

    masked = masked_art(art)
    backdrop = smooth_gradient(masked)

    # ── background آداپتیو: گرادیان تمام‌صفحه، بدون هیچ لبه‌ای ────────
    backdrop.save(f"{OUT}/android-icon-background.png", optimize=True)

    # ── foreground آداپتیو: فقط هنر، ۶۰٪، لبهٔ محو ───────────────────
    foreground = feathered_art(art, FOREGROUND_RATIO)
    foreground.save(f"{OUT}/android-icon-foreground.png", optimize=True)

    # ── monochrome ──────────────────────────────────────────────────
    monochrome().save(f"{OUT}/android-icon-monochrome.png", optimize=True)

    # ── icon (legacy + استور): هنر بزرگ روی همان گرادیان ─────────────
    legacy = Image.alpha_composite(backdrop.convert("RGBA"), legacy_art(art, LEGACY_RATIO))
    legacy.convert("RGB").save(f"{OUT}/icon.png", optimize=True)

    # ── splash: بدون ماسک لانچر، پس بزرگ‌تر و بدون زمینه ─────────────
    feathered_art(art, SPLASH_RATIO).save(f"{OUT}/splash-icon.png", optimize=True)

    # ── favicon ─────────────────────────────────────────────────────
    legacy.convert("RGB").resize((64, 64), Image.LANCZOS).save(
        f"{OUT}/favicon.png", optimize=True
    )

    print(f"icons generated from {SRC}")
    print(f"  content box      : {box}")
    print(f"  foreground ratio : {FOREGROUND_RATIO}  (launcher keeps central 0.667)")
    print(f"  feather          : {FEATHER_RATIO} of the art edge")


if __name__ == "__main__":
    main()
