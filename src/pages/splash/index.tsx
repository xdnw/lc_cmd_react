import { Navigate } from "react-router-dom";

// The public catalog is the entry point, not a gate to the application.
export default function Splash() {
  return <Navigate to="/home" replace />;
}
