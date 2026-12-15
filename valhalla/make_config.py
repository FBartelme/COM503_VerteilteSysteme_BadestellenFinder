"""Erzeugt die Valhalla-Konfiguration für das Fußwege-Netz von Österreich.

Aufruf: python make_config.py <Datenordner>
"""
import json
import sys
from pathlib import Path

from valhalla import get_config

data = Path(sys.argv[1]).resolve()
config = get_config(tile_extract="", tile_dir=str(data / "tiles"), verbose=False)

# Nur lokal erreichbar: Den Dienst ruft ausschließlich das Backend auf.
config["httpd"]["service"]["listen"] = "tcp://127.0.0.1:8002"

# Grenz- und Zeitzonen-Datenbanken werden für Fußwege nicht benötigt.
config["mjolnir"]["admin"] = ""
config["mjolnir"]["timezone"] = ""

# Nur die Aktionen erlauben, die die App verwendet.
config["loki"]["actions"] = ["sources_to_targets", "route", "status"]

(data / "valhalla.json").write_text(json.dumps(config, indent=2), encoding="utf-8")
