const express = require("express");
const cors = require("cors");
require("dotenv").config();

const app = express();
const port = process.env.PORT || 5000;

// middleware
app.use(cors());
app.use(express.json());

// প্রথম route
app.get("/", (req, res) => {
  res.send("Community Events Server is running");
});

app.listen(port, () => {
  console.log(`Server running on port ${port}`);
});