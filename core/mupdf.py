"""Single import point for PyMuPDF (the module was renamed from `fitz` to `pymupdf`)."""

try:
    import pymupdf as fitz
except ImportError:  # PyMuPDF < 1.24.3
    import fitz

# MuPDF prints warnings about slightly broken PDFs straight to the console.
try:
    fitz.TOOLS.mupdf_display_errors(False)
    fitz.TOOLS.mupdf_display_warnings(False)
except AttributeError:
    pass

__all__ = ["fitz"]
