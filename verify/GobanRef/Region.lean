import GobanRef
import GobanRef.Spec
import GobanRef.Group
import GobanRef.Score

/-!
# Empty regions and territory match their definitions

* `mem_emptyRegion_iff`: `emptyRegion` returns exactly the specification's `EmptyRegion`,
  including enough search steps. `emptyRegion_nodup`: it lists each point once. Both reuse the
  group-search proofs in `GobanRef.Group`: `emptyRegion`'s search is `group`'s search for the
  empty "colour" (`emptyRegion_go`).
* `territory_iff`: a point counts as a colour's territory exactly when it is empty, its region
  borders that colour's stones (at least one) and no others, and the region doesn't count for
  nobody.
* `territory_meaning`: the same for the count in `score`, stated with the specification only:
  under territory rules, the region must also touch no seki stone.
-/

namespace GobanRef.Region

open GobanRef Spec Score Group

/-! ## The search -/

/-- `emptyRegion`'s search is `group`'s search with the empty point's contents, `none`. -/
theorem emptyRegion_go (size : Nat) (cells : Array (Option Color)) :
    ∀ (fuel : Nat) (todo seen : List Point),
      emptyRegion.go size cells fuel todo seen = group.go size cells none fuel todo seen
  | 0, todo, seen => by
    rw [emptyRegion.go.eq_def, group.go.eq_def]
    cases todo <;> rfl
  | fuel + 1, [], seen => by
    rw [emptyRegion.go.eq_def, group.go.eq_def]
  | fuel + 1, p :: rest, seen => by
    rw [emptyRegion.go.eq_def, group.go.eq_def]
    have hsame : ((cell cells (index size p)) != none) = (cell cells (index size p)).isSome := by
      cases cell cells (index size p) <;> rfl
    simp only [hsame]
    split <;> exact emptyRegion_go size cells fuel _ _

/-- `emptyRegion` returns exactly the points of the specification's empty region. -/
theorem mem_emptyRegion_iff {size : Nat} {cells : Array (Option Color)} {p q : Point}
    (hp : InBounds size p) :
    q ∈ emptyRegion size cells p ↔ EmptyRegion size cells p q := by
  simp only [emptyRegion, EmptyRegion]
  by_cases h : (cell cells (index size p)).isSome = true
  · simp only [h, if_true, List.not_mem_nil, false_iff, not_and]
    intro hn
    simp only [stoneAt] at hn
    rw [hn] at h
    exact absurd h (by decide)
  · have hn : cell cells (index size p) = none := by
      cases hc : cell cells (index size p) <;> simp_all
    have key := (go_spec (cells := cells) _ _ _ (inv_initial hp)).1 q
    rw [hn] at key
    simp only [h, Bool.false_eq_true, if_false, emptyRegion_go, stoneAt, hn, true_and]
    exact key

/-- `emptyRegion` lists each point once. -/
theorem emptyRegion_nodup (size : Nat) (cells : Array (Option Color)) {p : Point} (hp : InBounds size p) :
    (emptyRegion size cells p).Nodup := by
  simp only [emptyRegion]
  split
  · exact List.nodup_nil
  · rename_i h
    have hn : cell cells (index size p) = none := by
      cases hc : cell cells (index size p) <;> simp_all
    have key := (go_spec (cells := cells) _ _ _ (inv_initial hp)).2
    rw [hn] at key
    simp only [emptyRegion_go]
    exact key

/-! ## Who a point counts for -/

theorem mem_borders {size : Nat} {cells : Array (Option Color)} {c : Color} :
    ∀ {region : List Point}, c ∈ borders size cells region ↔
      ∃ q ∈ region, ∃ r ∈ neighbours size q, cell cells (index size r) = some c
  | [] => by simp [borders]
  | q :: rest => by
    show c ∈ (neighbours size q).filterMap (fun r => cell cells (index size r)) ++ borders size cells rest ↔ _
    rw [List.mem_append, List.mem_filterMap, mem_borders]
    simp only [List.mem_cons]
    constructor
    · rintro (⟨r, hr, he⟩ | ⟨q', hq', r, hr, he⟩)
      · exact ⟨q, Or.inl rfl, r, hr, he⟩
      · exact ⟨q', Or.inr hq', r, hr, he⟩
    · rintro ⟨q', rfl | hq', r, hr, he⟩
      · exact Or.inl ⟨r, hr, he⟩
      · exact Or.inr ⟨q', hq', r, hr, he⟩

/-- The colours around a region are all `c`, and there is at least one. -/
def BordersOnly (colours : List Color) (c : Color) : Prop := (∃ x, x ∈ colours) ∧ ∀ x ∈ colours, x = c

theorem owner_eq_some {size : Nat} {cells : Array (Option Color)} {N : List Point → Bool} {p : Point} {c : Color} :
    owner size cells N p = some c ↔
      N (emptyRegion size cells p) = false ∧ BordersOnly (borders size cells (emptyRegion size cells p)) c := by
  simp only [owner, BordersOnly]
  generalize borders size cells (emptyRegion size cells p) = colours
  cases hN : N (emptyRegion size cells p) <;> simp only [if_true, Bool.false_eq_true, if_false, reduceCtorEq, false_and, true_and]
  -- Nothing is neutral: the colours decide.
  have allc : ∀ d : Color, (colours.all (· == d) = true) ↔ ∀ x ∈ colours, x = d := by
    intro d; simp [List.all_eq_true]
  have nonempty : (!colours.isEmpty) = true ↔ ∃ x, x ∈ colours := by
    cases colours <;> simp
  cases c
  · -- Black
    by_cases hb : (!colours.isEmpty && colours.all (· == .black)) = true
    · simp only [hb, if_true, true_iff]
      simp only [Bool.and_eq_true] at hb
      exact ⟨nonempty.mp hb.1, (allc _).mp hb.2⟩
    · simp only [hb, Bool.false_eq_true, if_false]
      constructor
      · split <;> simp
      · rintro ⟨hne, hall⟩
        exact absurd (by simp only [Bool.and_eq_true]; exact ⟨nonempty.mpr hne, (allc _).mpr hall⟩) hb
  · -- White
    by_cases hb : (!colours.isEmpty && colours.all (· == .black)) = true
    · simp only [hb, if_true, Option.some.injEq, reduceCtorEq, false_iff, not_and]
      simp only [Bool.and_eq_true] at hb
      intro hne hall
      obtain ⟨x, hx⟩ := hne
      have := (allc _).mp hb.2 x hx
      rw [hall x hx] at this
      cases this
    · simp only [hb, Bool.false_eq_true, if_false]
      by_cases hw : (!colours.isEmpty && colours.all (· == .white)) = true
      · simp only [hw, if_true, true_iff]
        simp only [Bool.and_eq_true] at hw
        exact ⟨nonempty.mp hw.1, (allc _).mp hw.2⟩
      · simp only [hw, Bool.false_eq_true, if_false, reduceCtorEq, false_iff, not_and]
        intro hne hall
        exact hw (by simp only [Bool.and_eq_true]; exact ⟨nonempty.mpr hne, (allc _).mpr hall⟩)

/--
A point is a colour's territory exactly when it's empty, its region doesn't count for nobody,
and the region borders stones of that colour and no other, by the specification's definitions.
-/
theorem territory_iff {size : Nat} {cells : Array (Option Color)} {N : List Point → Bool} {p : Point} {c : Color}
    (hp : InBounds size p) :
    kindAt size cells N p = .territory c ↔
      stoneAt size cells p = none ∧
      N (emptyRegion size cells p) = false ∧
      (∃ q r, EmptyRegion size cells p q ∧ Adjacent size q r ∧ stoneAt size cells r = some c) ∧
      (∀ q r c', EmptyRegion size cells p q → Adjacent size q r → stoneAt size cells r = some c' → c' = c) := by
  have hkind : kindAt size cells N p = .territory c ↔ stoneAt size cells p = none ∧ owner size cells N p = some c := by
    simp only [kindAt, stoneAt]
    cases cell cells (index size p) <;> simp only [reduceCtorEq, false_and, true_and]
    cases owner size cells N p <;> simp
  rw [hkind, owner_eq_some]
  simp only [BordersOnly, mem_borders]
  -- Points of the region and their neighbours, in the specification's words.
  have region : ∀ q, q ∈ emptyRegion size cells p ↔ EmptyRegion size cells p q := fun q => mem_emptyRegion_iff hp
  have near : ∀ q r, EmptyRegion size cells p q → (r ∈ neighbours size q ↔ Adjacent size q r) :=
    fun q r hq => mem_neighbours hq.2.inBounds
  constructor
  · rintro ⟨hempty, hN, ⟨x, q, hq, r, hr, he⟩, hall⟩
    have hq' := (region q).mp hq
    refine ⟨hempty, hN, ⟨q, r, hq', (near q r hq').mp hr, ?_⟩, ?_⟩
    · rw [hall x ⟨q, hq, r, hr, he⟩] at he
      exact he
    · intro q' r' c' hq'' hadj he'
      exact hall c' ⟨q', (region q').mpr hq'', r', (near q' r' hq'').mpr hadj, he'⟩
  · rintro ⟨hempty, hN, ⟨q, r, hq, hadj, he⟩, hall⟩
    refine ⟨hempty, hN, ⟨c, q, (region q).mpr hq, r, (near q r hq).mpr hadj, he⟩, ?_⟩
    rintro x ⟨q', hq', r', hr', he'⟩
    have hq'' := (region q').mp hq'
    exact hall q' r' x hq'' ((near q' r' hq'').mp hr') he'

/--
What territory means in the count: with dead stones off the board, a point counts for a colour
exactly when it is empty, its region borders living stones of only that colour (at least one),
and, under territory rules, the region touches no seki stone.
-/
theorem territory_meaning (size : Nat) (cells : Array (Option Color)) (s : Settings) (p : Point) (c : Color)
    (hp : InBounds size p) :
    kindAt size (aliveCells size cells s) (neutralRegion size cells s) p = .territory c ↔
      stoneAt size (aliveCells size cells s) p = none ∧
      (∃ q r, EmptyRegion size (aliveCells size cells s) p q ∧ Adjacent size q r ∧
        stoneAt size (aliveCells size cells s) r = some c) ∧
      (∀ q r c', EmptyRegion size (aliveCells size cells s) p q → Adjacent size q r →
        stoneAt size (aliveCells size cells s) r = some c' → c' = c) ∧
      (s.rules = .territory → ¬ ∃ q r, EmptyRegion size (aliveCells size cells s) p q ∧ Adjacent size q r ∧
        (stoneAt size (aliveCells size cells s) r).isSome ∧ s.status r = .seki) := by
  rw [territory_iff hp]
  have hseki : neutralRegion size cells s (emptyRegion size (aliveCells size cells s) p) = false ↔
      (s.rules = .territory → ¬ ∃ q r, EmptyRegion size (aliveCells size cells s) p q ∧ Adjacent size q r ∧
        (stoneAt size (aliveCells size cells s) r).isSome ∧ s.status r = .seki) := by
    simp only [neutralRegion, touchesSeki, Bool.and_eq_false_iff, List.any_eq_false, Bool.and_eq_true, beq_iff_eq,
      not_and, Bool.not_eq_true]
    constructor
    · rintro (hr | hall) hr' ⟨q, r, hq, hadj, hstone, hs⟩
      · rw [hr'] at hr; exact absurd hr (by decide)
      · have := hall q ((mem_emptyRegion_iff hp).mpr hq) r ((mem_neighbours hq.2.inBounds).mpr hadj)
        simp only [List.any_eq_false, Bool.and_eq_true, beq_iff_eq, not_and] at this
        exact absurd hs (by simpa [stoneAt] using this hstone)
    · intro h
      cases hr : s.rules
      · right
        intro q hq r hr' hstone hs
        exact h hr ⟨q, r, (mem_emptyRegion_iff hp).mp hq,
          (mem_neighbours ((mem_emptyRegion_iff hp).mp hq).2.inBounds).mp hr', hstone, hs⟩
      · left; rfl
  rw [hseki]
  constructor
  · rintro ⟨a, b, c', d⟩; exact ⟨a, c', d, b⟩
  · rintro ⟨a, c', d, b⟩; exact ⟨a, b, c', d⟩

end GobanRef.Region
