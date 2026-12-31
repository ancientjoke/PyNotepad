"""Makes the book of deep-pdf.mjs smaller: python3 tools/smaller.py raw.pdf out.pdf "Title" [black]

The formulas are outlines, and Chromium writes their places with eight digits. Two decimals are less
than a hundredth of a point and save more than a quarter of the file. With "black" all pages get a black background, for white letters. Needs pymupdf.
"""

import re
import sys

import pymupdf

number = re.compile(rb"-?\d*\.\d{3,}")
path = re.compile(rb"^[-\d. ]+ [clm]$", re.M)
short = lambda m: (b"%.2f" % float(m.group())).rstrip(b"0").rstrip(b".")

source, target, title = sys.argv[1:4]
doc = pymupdf.open(source)
for xref in range(1, doc.xref_length()):
    if doc.xref_is_stream(xref) and not re.search(r"/(ObjStm|XRef|XML|Image|FontFile|Length1)\b", doc.xref_object(xref)):
        old = doc.xref_stream(xref)
        new = path.sub(lambda m: number.sub(short, m.group()), old)
        if len(new) < len(old):
            doc.update_stream(xref, new)
if "black" in sys.argv[4:]:
    for page in doc:
        page.draw_rect(page.rect, color=None, fill=(0, 0, 0), overlay=False)
doc.set_metadata({"title": title})
doc.save(target, garbage=4, deflate=True, use_objstms=1)
