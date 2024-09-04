/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-nocheck

import { useDispatch, useSelector } from "react-redux";
import {
  getRunDatasetResponse,
  getRunDatasetResponseStatus,
  runGetDataset,
} from "@/store/getDataset/getDatasetSlice";
import { useEffect } from "react";
import { DataGrid, GridToolbar } from "@mui/x-data-grid";
import { Button, Card, CardHeader, Container } from "@mui/material";
import { NavLink } from "react-router-dom";

import "./styles.scss";

const DatasetPreview = () => {
  const dispatch = useDispatch();

  useEffect(() => {
    dispatch(runGetDataset());
  }, []);

  const getDatasetResponse = useSelector(getRunDatasetResponse);
  const getDatasetResponseStatus = useSelector(getRunDatasetResponseStatus);

  const columns = [];
  const rows = [];

  if (getDatasetResponseStatus === "succeeded") {
    Object.keys(getDatasetResponse[0]).map((el) => {
      columns.push({ field: el });
    });

    getDatasetResponse.map((el, index) => {
      rows.push({
        ...el,
        id: index,
      });
    });
  }

  return (
    <>
      <Container maxWidth="xl">
        <Card>
          <CardHeader title={"Dataset Preview"} />

          <div style={{ height: 500, width: "100%" }}>
            {getDatasetResponseStatus === "succeeded" ? (
              <DataGrid
                columns={columns}
                rows={rows}
                slots={{
                  toolbar: GridToolbar,
                }}
              />
            ) : null}
          </div>
        </Card>
        <div className="anonymizeButton">
          <NavLink to="/form">
            <Button variant="contained" disableElevation>
              Anonymize
            </Button>
          </NavLink>
        </div>
      </Container>
    </>
  );
};

export default DatasetPreview;
