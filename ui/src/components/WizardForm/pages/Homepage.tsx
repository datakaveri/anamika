import React from 'react';
import { Container, Grid, Typography, Button, Paper, Box } from '@mui/material';
import { incrementByAmount } from '@/store/counter/counterSlice';
import { useDispatch } from 'react-redux';

function Homepage() {

const dispatch = useDispatch();
  return (
    <Container 
      maxWidth={false} 
      sx={{ 
        backgroundColor: '#f5f5f5', // Light gray
        minHeight: '100vh', // Full page height
        padding: 4 
      }}
    >
      <Grid container spacing={4} alignItems="center" sx={{ minHeight: '100vh' }}>
        {/* Left side: Text content */}
        <Grid item xs={12} md={6}>
          <Box 
            sx={{ 
              textAlign: 'center', 
              marginTop: '-12%' // Adjust this value to shift the content downwards
            }}
          >
            <Typography variant="h4" component="h1" gutterBottom sx={{ mb: 3 }}>
              Try out the Secure De-Identification Pipeline
            </Typography>
            <Typography variant="body1" paragraph sx={{ mb: 3 }}>
              Explore the customizable de-identification pipeline using Privacy Enhancing Frameworks such as Differential Privacy, K-Anonymization 
            </Typography>
            <Button variant="contained" color="primary" size="large" sx={{ mt: 2 }}
            onClick={() => {
                dispatch(incrementByAmount(2));
            }}>
              Start
            </Button>
          </Box>
        </Grid>
        
        {/* Right side: Image or video */}
        <Grid item xs={12} md={6}>
          <Paper elevation={3}>
            <Box
              component="img"
              sx={{
                width: '100%',
                height: 'auto',
                display: 'block',
              }}
              alt="Preview"
              src="src/assets/images/image1-2.png" // Replace with actual image or video src
            />
          </Paper>
        </Grid>
      </Grid>
    </Container>
  );
}

export default Homepage;
