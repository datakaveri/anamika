import { Form } from "react-final-form";
import SwitchComponent from "./SwitchComponent";
import { useDispatch, useSelector } from "react-redux";
import { RootState } from "../../store/store";
import { decrement, increment, incrementByAmount, resets } from "../../store/counter/counterSlice";
import { createContext, useState } from "react";
import { Button, Card, Container } from "@mui/material";
import "./styles.scss";
import { DialogComponent } from "./components/DialogComponent";
import { runPipeline } from "../../store/pipeline/pipelineSlice";
import InputValues from "./InputValues/InputValues";

export const FormValuesContext = createContext(null);
export const DialogComponentContext = createContext(false);

export const FormComponent = () => {
    const count = useSelector((state: RootState) => state.counter.value);
    const dispatch = useDispatch();

    const [open, setOpen] = useState(false);

    const handleClickOpen = () => {
        setOpen(true);
    };

    const resetPage = (form) => {
        form.reset();
        dispatch(resets());
    };

    const onSubmit = async (values: object) => {
        dispatch(runPipeline(values));
        handleClickOpen();
    };

    return (
        <>
            <Container
                fixed
                sx={{
                    maxWidth: "80%",
                }}
            >
                <Card>
                    <Form
                        onSubmit={onSubmit}
                        render={({
                            handleSubmit,
                            form,
                            submitting,
                            pristine,
                            values,
                        }) => (
                            <form onSubmit={handleSubmit}>
                                <FormValuesContext.Provider value={values}>
                                    <SwitchComponent />
                                    <DialogComponentContext.Provider value={open}>
                                        <DialogComponent setOpen={setOpen} />
                                    </DialogComponentContext.Provider>
                                </FormValuesContext.Provider>

                                <div className="buttons">
                                    {count > 1 ? (
                                        <Button
                                            variant="contained"
                                            disableElevation
                                            onClick={() => dispatch(decrement({ data_type: values.data_type }))}
                                        >
                                            Previous
                                        </Button>
                                    ) : null}

                                    {count === 1 ? null : (
                                        <>
                                            <Button
                                                variant="contained"
                                                color="secondary"
                                                disableElevation
                                                onClick={() => resetPage(form)}
                                            >
                                                Reset
                                            </Button>

											{count !== 6 && count !== 7 && (
                                        <Button
                                            variant="contained"
                                            color="success"
                                            type="submit"
                                            disableElevation
                                            disabled={submitting || pristine}
                                        >
                                            Submit
                                        </Button>
                                    )}
                                        </>
                                    )}

                                    {((values.data_type === "spatioTemporal" && count === 4) ||
                                        (values.data_type === "medical" && count === 5) ||
                                        count >= 8 ||
                                        count === 2) ? null : (
                                        <Button
                                            onClick={() => dispatch(increment())}
                                            variant="contained"
                                            disableElevation
                                            disabled={count === 1 ? submitting || pristine : false}
                                        >
                                            {count === 1 ? "Next" : "Skip / Next"}
                                        </Button>
                                    )}
                                </div>

                                <InputValues values = {values}/>

                            </form>
                        )}
                    />
                </Card>
            </Container>
        </>
    );
};
