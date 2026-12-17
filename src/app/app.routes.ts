import { Routes } from "@angular/router";
import { Home } from "./components/home/home/home";
import { Sudoku } from "./components/sudoku/sudoku/sudoku";


export const routes: Routes = [
  { path: "", component: Home },
  { path: "sudoku", component: Sudoku },
  { path: "**", redirectTo: "" },
];
