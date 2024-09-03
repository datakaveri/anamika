/* eslint-disable @typescript-eslint/ban-ts-comment */
/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @typescript-eslint/no-unused-vars */
// @ts-nocheck

import { Form } from "react-final-form";
import SwitchComponent from "./SwitchComponent";
import { useDispatch, useSelector } from "react-redux";
import { RootState } from "../../store/store";
import {
  decrement,
  increment,
  incrementByAmount,
} from "../../store/counter/counterSlice";
import { createContext } from "react";
import { Button, Card, Container } from "@mui/material";
import "./styles.scss";
import { getPipelineStatus } from "@/store/pipeline/pipelineSlice";
import FullScreenLoader from "../FullScreenLoader/FullScreenLoader";
import { FormApi } from "final-form";

export const FormValuesContext = createContext(null);
export const FormControlContext = createContext<FormApi>(null);

export const DialogComponentContext = createContext(false);

export const FormComponent = () => {
  const count = useSelector((state: RootState) => state.counter.value);
  const dispatch = useDispatch();
  const pipelineStatus = useSelector(getPipelineStatus);

  /*const resetQuery = (form) => {
		form.reset();
		dispatch(incrementByAmount(2));
	};*/

  const resetDataset = (
    form: FormApi<Record<string, any>, Partial<Record<string, any>>>
  ) => {
    form.reset();
    dispatch(incrementByAmount(3));
  };

  const onSubmit = async () => {};

  return (
    <>
      <Container
        fixed
        sx={{
          maxWidth: "80%",
        }}
      >
        {pipelineStatus === "pending" && <FullScreenLoader />}
        <Card>
          <Form
            onSubmit={onSubmit}
            render={({
              handleSubmit,
              form,
              //submitting,
              //pristine,
              values,
            }) => {
              return (
                <form onSubmit={handleSubmit}>
                  <FormValuesContext.Provider value={values as any}>
                    <FormControlContext.Provider value={form}>
                      <SwitchComponent />
                    </FormControlContext.Provider>
                  </FormValuesContext.Provider>

                  <div className="buttons">
                    <>
                      {count > 2 && (
                        <Button
                          variant="contained"
                          disableElevation
                          onClick={() => {
                            dispatch(decrement());
                          }}
                        >
                          Previous
                        </Button>
                      )}

                      {count > 2 && (
                        <Button
                          variant="contained"
                          color="secondary"
                          disableElevation
                          onClick={() => {
                            values.operations.includes("dp")
                              ? dispatch(incrementByAmount(4))
                              : values.operations.includes("k_anonymize")
                              ? dispatch(incrementByAmount(6))
                              : null;
                          }}
                        >
                          Reset Query
                        </Button>
                      )}

                      {count > 3 && (
                        <Button
                          variant="contained"
                          color="secondary"
                          disableElevation
                          onClick={() => resetDataset(form)}
                        >
                          Reset Dataset
                        </Button>
                      )}
                      {count < 8 && count > 3 && count !== 5 && (
                        <Button
                          onClick={() => {
                            dispatch(increment());
                          }}
                          variant="contained"
                          disableElevation
                        >
                          Next
                        </Button>
                      )}
                      {count === 3 && values["data_type"] ? (
                        <Button
                          onClick={() => {
                            if (values.operations.includes("k_anonymize")) {
                              dispatch(incrementByAmount(6));
                            } else {
                              dispatch(increment());
                            }
                          }}
                          variant="contained"
                          disableElevation
                        >
                          Next
                        </Button>
                      ) : null}
                    </>
                  </div>
                </form>
              );
            }}
          />
        </Card>
      </Container>
    </>
  );
};
