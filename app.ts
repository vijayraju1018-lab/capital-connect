import investorRoutes from "./modules/investor/routes/investor.routes";

// Add after your existing middleware configuration
app.use("/api/v1/investors", investorRoutes);