"""Extract the terminal foreground for Icon Composer and Android from the full-bleed master."""

from pathlib import Path
from xml.etree import ElementTree as ET

root = Path(__file__).resolve().parent
svg_namespace = "http://www.w3.org/2000/svg"
ET.register_namespace("", svg_namespace)
terminal = ET.parse(root / "logo.svg").getroot()
background = terminal.find(f"{{{svg_namespace}}}rect[@id='background']")
if background is None:
    raise ValueError("The SVG master must contain a background rectangle named 'background'.")

terminal.remove(background)
ET.indent(terminal, space="  ")
layer = root / "app-icon.icon" / "Assets" / "terminal.svg"
layer.write_bytes(ET.tostring(terminal, encoding="utf-8") + b"\n")
