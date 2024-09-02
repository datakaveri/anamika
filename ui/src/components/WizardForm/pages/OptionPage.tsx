import { Box, Button, CardHeader } from "@mui/material";
import { useDispatch } from "react-redux";
import { incrementByAmount } from "../../../store/counter/counterSlice";
import { useContext } from "react";
import { FormControlContext, FormValuesContext } from "..";


const OptionPage = () => {
   const dispatch = useDispatch();
   const form = useContext(FormControlContext);


   return (
       <>
           <CardHeader title={"Choose an Option"} />
           <div className="buttons" style={{ marginBottom: "90px" }}>
               <Button
                   className="optionButtons"
                   onClick={() => {
                       form.change("operations", ["dp"]);
                       dispatch(incrementByAmount(3));
                   }}
                   variant="contained"
                   disableElevation
               >
                   Differentially Private Release
               </Button>
               <Button
                   className="optionButtons"
                   onClick={() => {
                       form.change("operations", [
                           "suppress",
                           "pseudonymize",
                           "k_anonymize",
                       ]);
                       dispatch(incrementByAmount(3));
                   }}
                   variant="contained"
                   disableElevation
               >
                   K-Anonymized Release
               </Button>
           </div>
           <div>
               <Box
               component="img"
               sx={{
                   width: '100%',
                   height: 'auto',
                   display: 'block',
               }}
               alt="DP_Pipeline Flow"
               src="src/assets/images/DP_Pipeline.png"
               />
           </div>
       </>
   );
};


export default OptionPage;
