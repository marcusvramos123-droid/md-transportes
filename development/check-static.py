from collections import Counter
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
import tempfile
import tomllib
from urllib.parse import urlsplit
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
MANIFESTS = sorted(ROOT.glob("*.webmanifest"))


class Page(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = Counter()
        self.refs = []
        self.scripts = []
        self.inline = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if "id" in attrs:
            self.ids[attrs["id"]] += 1
        self.refs.extend(attrs[key] for key in ("href", "src") if attrs.get(key))
        if tag == "script" and "src" not in attrs:
            self.inline = (attrs.get("type", ""), [])

    def handle_data(self, data):
        if self.inline is not None:
            self.inline[1].append(data)

    def handle_endtag(self, tag):
        if tag == "script" and self.inline is not None:
            kind, chunks = self.inline
            self.scripts.append((kind, "".join(chunks)))
            self.inline = None


def check_reference(source, value, artifact):
    url = urlsplit(value)
    if not url.scheme and not url.netloc and url.path:
        if url.path.startswith(("/simular/whatsapp/", "/simular/mapa", "/simular/email/", "/simular/telefone/")):
            return  # rotas do servidor local
        target = artifact / url.path.lstrip("/")
        if url.path.endswith("/"):
            target /= "index.html"
        assert target.is_file(), f"{source}: referência ausente: {url.path}"


def run(*command):
    subprocess.run(command, cwd=ROOT, check=True)


def main():
    package = json.loads((ROOT / "package.json").read_text())
    lock = json.loads((ROOT / "package-lock.json").read_text())
    for key in ("dependencies", "devDependencies"):
        assert package[key] == lock["packages"][""][key], f"Lockfile diverge em {key}"
    config = tomllib.loads((ROOT / "netlify.toml").read_text())
    # Deploy só é permitido através da camada de produção (producao/aplicar.mjs), que troca a configuração DEV.
    assert not config or "producao/aplicar.mjs" in config.get("build", {}).get("command", ""), \
        "Deploy sem a camada de produção"
    assert "node development/emulators.mjs serve" in package["scripts"]["dev:serve"]
    ET.parse(ROOT / "sitemap.xml")
    assert json.loads((ROOT / "firestore.indexes.json").read_text())["indexes"]
    scripts = [
        *ROOT.glob("*.js"), *ROOT.glob("vendor/*.js"),
        *ROOT.glob("netlify/functions/*.mjs"), *ROOT.glob("development/**/*.mjs"),
        *(p for section in ("pages", "components", "services", "utils")
          for p in (ROOT / section).rglob("*.js"))
    ]
    references = 0
    with tempfile.TemporaryDirectory(prefix="md-static-") as directory:
        artifact = Path(directory) / "_site"
        run("node", "--input-type=module", "-e",
            "import { build } from './development/build.mjs'; await build(process.argv[1]);", str(artifact))
        assert not ({".git", ".github", "development", "node_modules", "netlify", "seguranca",
                     "firebase.local.json", "firestore.rules", "firestore.indexes.json", "package.json", "package-lock.json"} &
                    {path.name for path in artifact.iterdir()})
        assert isinstance(json.loads((artifact / "versao.json").read_text())["v"], str)
        firebase = (artifact / "firebase-config.js").read_text()
        assert "projectId: 'demo-md-transportes'" in firebase and "import(`/__sdk/" in firebase
        assert "firebaseapp.com" not in firebase and "RECAPTCHA_SITE_KEY" not in firebase
        assert "googletagmanager.com" not in (artifact / "analytics.js").read_text()
        pages = sorted(ROOT.glob("*.html"))
        for path in pages:
            page = Page()
            page.feed(path.read_text())
            assert all(count == 1 for count in page.ids.values()), f"{path.name}: ID duplicado"
            for ref in page.refs:
                check_reference(path.name, ref, artifact)
                references += 1
            for index, (kind, source) in enumerate(page.scripts):
                if kind == "application/ld+json":
                    json.loads(source)
                elif kind in ("", "module"):
                    extension = "mjs" if kind == "module" else "cjs"
                    script = Path(directory) / f"{path.stem}-{index}.{extension}"
                    script.write_text(source)
                    scripts.append(script)
        for path in MANIFESTS:
            manifest = json.loads(path.read_text())
            for ref in [manifest["start_url"], *(icon["src"] for icon in manifest["icons"])]:
                check_reference(path.name, ref, artifact)
                references += 1
        source = (ROOT / "sw.js").read_text()
        precache = re.search(r"const ARQUIVOS = \[(.*?)\];", source, re.S)
        assert precache, "Precache não encontrado"
        for ref in re.findall(r"'([^']+)'", precache[1]):
            check_reference("sw.js", ref, artifact)
            references += 1
        for section in ("pages", "components", "services", "utils"):
            for module in (artifact / section).rglob("*.js"):
                for spec in re.findall(r"""(?m)^import[^\n]+from ['"](\.[^'"]+)['"]""", module.read_text()):
                    dependency = (module.parent / spec).resolve()
                    assert dependency.is_relative_to(artifact) and dependency.is_file(), (module, spec)
        for script in scripts:
            run("node", "--check", str(script))
        files = sum(path.is_file() for path in artifact.rglob("*"))
        print(f"{len(pages)} HTML, {len(MANIFESTS)} manifestos, {references} referências e "
              f"{len(scripts)} scripts válidos. Artefato com {files} arquivos.")


if __name__ == "__main__":
    main()
