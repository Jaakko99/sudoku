import { CommonModule } from '@angular/common';
import { Component, OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

type Difficulty = 'easy' | 'medium' | 'hard';

interface SavedSummary {
  difficulty: Difficulty;
  seconds: number;
  mistakes: number;
  isWon: boolean;
}

const STORAGE_KEY = 'sakura_sudoku_save_v1';

@Component({
  imports: [RouterLink,CommonModule],
  selector: 'app-home',
  styleUrl: './home.scss',
  templateUrl: './home.html',
})
export class Home implements OnInit {

  savedGame = signal<SavedSummary | null>(null);
  selectedDifficulty = signal<Difficulty>('easy');
  readonly difficulties: Difficulty[] = ['easy', 'medium', 'hard'];

  constructor(private router: Router) {}

  ngOnInit(): void {
    this.checkSavedGame();
  }

  private checkSavedGame(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (Array.isArray(data.board) && data.board.length === 9 && !data.isWon) {
        this.savedGame.set({
          difficulty: data.difficulty ?? 'easy',
          seconds: data.seconds ?? 0,
          mistakes: data.mistakes ?? 0,
          isWon: !!data.isWon,
        });
      }
    } catch {
      this.savedGame.set(null);
    }
  }

  formatTime(totalSeconds: number): string {
    const mins = Math.floor(totalSeconds / 60).toString().padStart(2, '0');
    const secs = (totalSeconds % 60).toString().padStart(2, '0');
    return `${mins}:${secs}`;
  }

  continueGame(): void {
    this.router.navigate(['/sudoku']);
  }

  startNewGame(): void {
    // Clear old save so Sudoku starts fresh on the chosen difficulty
    localStorage.removeItem(STORAGE_KEY);
    this.router.navigate(['/sudoku'], {
      queryParams: { difficulty: this.selectedDifficulty() },
    });
  }
}

