import unittest
from unittest.mock import patch
from urllib.parse import unquote

from app import main
from app.models import DatasetMeta


class ProjectExportHeaderTests(unittest.TestCase):
    def export(self, name):
        meta = DatasetMeta(id="p", source_filename="s.csv", n_rows=1, n_cols=1, name=name, variables=[])
        with (
            patch.object(main.storage, "dataset_exists", return_value=True),
            patch.object(main.storage, "load_meta", return_value=meta),
            patch.object(main.storage, "export_project_zip", return_value=b"zip"),
        ):
            return main.export_project("p").headers["content-disposition"]

    def test_non_latin1_names_download(self):
        header = self.export('Wellness – "Final" 🎉')
        header.encode("latin-1")  # a valid HTTP header value
        self.assertIn('filename="Wellness  Final .statstool"', header)
        encoded = header.split("filename*=UTF-8''", 1)[1]
        self.assertEqual(unquote(encoded), 'Wellness – "Final" 🎉.statstool')

    def test_plain_names_unchanged(self):
        header = self.export("Loyalty Analysis")
        self.assertIn('filename="Loyalty Analysis.statstool"', header)


if __name__ == "__main__":
    unittest.main()
