import GobanRef

/-- Acceptance fixture: a pass advances the turn and move number. -/
example : (GobanRef.apply (GobanRef.initial 5) .pass) =
    .accepted { (GobanRef.initial 5) with
      next := .white
      lastMove := some { kind := true, point := none, color := .black }
      moveNumber := 1
      previous := none } := by
  rfl

example :
    match GobanRef.apply (GobanRef.initial 5) (.play { x := 5, y := 0 }) with
    | .rejected b .outOfBounds => b = GobanRef.initial 5
    | _ => False := by
  rfl

example :
    let b0 := GobanRef.initial 3
    let b1 := match GobanRef.apply b0 (.play { x := 1, y := 0 }) with | .accepted b => b | _ => b0
    let b2 := match GobanRef.apply b1 (.play { x := 0, y := 0 }) with | .accepted b => b | _ => b1
    match GobanRef.apply b2 (.play { x := 0, y := 1 }) with
    | .accepted b => b.capturesBlack = 1
    | _ => False := by
  rfl
