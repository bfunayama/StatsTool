import unittest
from unittest.mock import patch

import pandas as pd
from fastapi import HTTPException

from app import main, storage
from app.models import DatasetMeta


class SafeIdTests(unittest.TestCase):
    def test_plain_ids_resolve_inside_the_data_folders(self):
        self.assertEqual(storage._set_dir("abc123").parent, storage.SETS_DIR)
        self.assertEqual(storage._project_dir("a-b_c").parent, storage.PROJECTS_DIR)

    def test_path_like_ids_are_rejected(self):
        for bad in ("..", "../x", "a/b", "/tmp", "", "a.b"):
            with self.subTest(bad=bad):
                with self.assertRaises(ValueError):
                    storage._set_dir(bad)
                with self.assertRaises(ValueError):
                    storage._project_dir(bad)
                self.assertFalse(storage.data_exists(bad))
                self.assertFalse(storage.dataset_exists(bad))

    def test_delete_data_never_leaves_the_sets_folder(self):
        with patch.object(storage.shutil, "rmtree") as rmtree:
            with self.assertRaises(ValueError):
                storage.delete_data("../projects")
        rmtree.assert_not_called()


class ReplaceMetaTests(unittest.TestCase):
    def setUp(self):
        self.stored = DatasetMeta(
            id="p1", source_filename="x.csv", n_rows=1, n_cols=1, data_id="d1", variables=[]
        )

    def put(self, payload):
        with (
            patch.object(main, "_load", return_value=(self.stored, pd.DataFrame())),
            patch.object(main.storage, "save_meta") as save,
        ):
            try:
                return main.replace_meta("p1", payload), save
            except HTTPException as err:
                return err, save

    def test_same_data_set_is_saved(self):
        result, save = self.put(self.stored.model_copy(update={"name": "Renamed"}))
        self.assertTrue(save.called)
        self.assertEqual(result.name, "Renamed")

    def test_changed_data_set_is_rejected(self):
        err, save = self.put(self.stored.model_copy(update={"data_id": "../../elsewhere"}))
        self.assertIsInstance(err, HTTPException)
        self.assertEqual(err.status_code, 400)
        self.assertFalse(save.called)


if __name__ == "__main__":
    unittest.main()
