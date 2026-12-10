#!/usr/bin/env bash
# دود تست انتهابه‌انتها روی محیط زنده (چک‌لیست ۲۴).
# فقط نقاط عمومی/محافظت‌شده را بررسی می‌کند — بدون نیاز به initData.
#
# ⚠️ دامنه‌ها: نسخهٔ قبلی به `infolange.kdns.fr` اشاره می‌کرد که **حذف شده**
# است؛ نتیجه این بود که این جاب در CI همیشه قرمز می‌شد، حتی وقتی بک‌اند
# سالم بود. دامنه‌های واقعی:
#   سایت بازاریابی → infolange.ir
#   کنسول ادمین   → admin.infolange.ir
#   API           → api.infolange.ir
set -u

API="${API:-https://api.infolange.ir/llwa74/9xkr2mqv/v1/gate}"
APP="${APP:-https://infolange.ir}"
ADMIN="${ADMIN:-https://admin.infolange.ir}"
fail=0

check() { # name expected actual
  if [ "$2" = "$3" ]; then echo "PASS  $1 ($3)"; else echo "FAIL  $1 (expected $2, got $3)"; fail=1; fi
}

code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 "$APP/")
check "site root" 200 "$code"

code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 "$ADMIN/")
check "admin console root" 200 "$code"

code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 "$API?action=plans")
check "plans (public)" 200 "$code"

code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 "$API?action=auth-config")
check "auth-config (public)" 200 "$code"

code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 "$API?action=home")
check "home without auth" 401 "$code"

code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 "$API?action=admin-users")
check "admin-users without auth" 401 "$code"

code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 25 -X POST "$API?action=complete-lesson" -H 'Content-Type: application/json' -d '{}')
check "complete-lesson without auth" 401 "$code"

body=$(curl -s --max-time 25 "$API?action=plans")
echo "$body" | grep -q '"ok":true' && echo "PASS  plans payload has ok:true" || { echo "FAIL  plans payload"; fail=1; }

# قرارداد پاسخ: هر پاسخ موفق باید requestId داشته باشد (برای پیگیری)
echo "$body" | grep -q '"requestId"' && echo "PASS  plans payload has requestId" || { echo "FAIL  requestId missing"; fail=1; }

echo "---"
[ "$fail" = "0" ] && echo "E2E SMOKE: OK" || echo "E2E SMOKE: FAILED"
exit "$fail"
