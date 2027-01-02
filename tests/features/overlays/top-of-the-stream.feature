Feature: Top of the stream

  @screen @9g/top-of-stream-rows
  Scenario: Remove a row and bring it back, change it and move it
    Given I have the settings of the widget "Top of the stream" open
    When I press "Remove row 3"
    Then I am told "Row removed. Undo brings it back."
    And the list "Rows" has:
      | shows       |
      | Top cheerer |
      | Top gifter  |
    When I press "Undo" on "Row removed. Undo brings it back."
    Then the list "Rows" has:
      | shows            |
      | Top cheerer      |
      | Top gifter       |
      | Biggest donation |
    And I can't press "Add a row"
    And the page says "Three rows is the most"
    When I choose "Top donor" for "Row 3 shows"
    Then the preview shows "Top donor"
    And the preview doesn't show "Biggest donation"
    When I go to "Row 3 shows" with the keyboard
    And I press the key "Alt + Up"
    Then the list "Rows" has:
      | shows       |
      | Top cheerer |
      | Top donor   |
      | Top gifter  |
    And the preview shows:
      | words       |
      | Top cheerer |
      | Top donor   |
      | Top gifter  |

  @screen @overlays/tops-no-kind-twice
  Scenario: Add a row, keep my own label on it, and remove them all
    Given I have the widget "Top of the stream", with:
      | what  | is          |
      | Row 1 | Top cheerer |
      | Row 2 | Top gifter  |
    And I have the settings of the widget "Top of the stream" open
    When I press "Add a row"
    Then the list "Rows" has:
      | shows            |
      | Top cheerer      |
      | Top gifter       |
      | Biggest donation |
    And I can choose these for "Row 3 shows":
      | choice           |
      | Biggest donation |
      | Top donor        |
      | Biggest cheer    |
      | Biggest raid     |
    When I type "Big hearts" in "Row 3: label on stream"
    And I choose "Top donor" for "Row 3 shows"
    Then the preview shows "Big hearts"
    And "Row 3: label on stream" has the words "Big hearts"
    When I press "Remove row 3"
    And I press "Remove row 2"
    And I press "Remove row 1"
    Then the page says "Add a row to show anything."

  @screen @overlays/tops-before-anyone
  Scenario: The tops before anyone, and who is lit when they take the top
    Given I have the widget "Top of the stream", with:
      | what          | is          |
      | Row 1         | Top cheerer |
      | Row 2         | Top gifter  |
      | Before anyone | Nobody yet  |
      | Empty rows    | Show it     |
    When my overlay opens in OBS
    Then on stream, "Top of the stream" has:
      | row         | who        | amount |
      | Top cheerer | Nobody yet |        |
      | Top gifter  | Nobody yet |        |
    When I change the widget "Top of the stream" to have:
      | what       | is           |
      | Empty rows | Hide the row |
    Then on stream, "Top of the stream" isn't showing
    When Kettle_Kat cheers 500 bits
    And 3 seconds pass
    Then on stream, "Top of the stream" has:
      | row         | who        | amount   |
      | Top cheerer | Kettle_Kat | 500 bits |
    And on stream, "Kettle_Kat" isn't lit
    When Rookwood cheers 600 bits
    Then on stream, "Top of the stream" has:
      | row         | who      | amount   |
      | Top cheerer | Rookwood | 600 bits |
    And on stream, "Rookwood" is lit
    When 3 seconds pass
    And Rookwood cheers 100 bits
    Then on stream, "700 bits" is lit
    And on stream, "Rookwood" isn't lit

  @core @9g/top-cheerer
  Scenario: Who is the top cheerer, and whose cheer is the biggest
    Given I am live
    And I have the widget "Top of the stream", with:
      | what  | is            |
      | Row 1 | Top cheerer   |
      | Row 2 | Biggest cheer |
    When Kettle_Kat cheers 500 bits
    Then on stream, "Top of the stream" has:
      | row           | who        | amount   |
      | Top cheerer   | Kettle_Kat | 500 bits |
      | Biggest cheer | Kettle_Kat | 500 bits |
    When 1 minute passes
    And Rookwood cheers 500 bits
    Then on stream, "Top cheerer" says "Kettle_Kat"
    When Kettle_Kat cheers 100 bits
    Then on stream, "Top of the stream" has:
      | row           | who        | amount   |
      | Top cheerer   | Kettle_Kat | 600 bits |
      | Biggest cheer | Kettle_Kat | 500 bits |
    When Rookwood cheers 101 bits
    Then on stream, "Top of the stream" has:
      | row           | who        | amount   |
      | Top cheerer   | Rookwood   | 601 bits |
      | Biggest cheer | Kettle_Kat | 500 bits |
    When SubSam cheers 700 bits
    And somebody cheers 900 bits
    Then on stream, "Top cheerer" says "SubSam"
    And on stream, "Top cheerer" says "700 bits"

  @core @overlays/who-is-top
  Scenario: Who is the top gifter, and whose raid is the biggest
    Given I am live
    And I have the widget "Top of the stream", with:
      | what  | is           |
      | Row 1 | Top gifter   |
      | Row 2 | Biggest raid |
    When Kettle_Kat gifts 2 subs
    And somebody gifts 10 subs
    Then on stream, "Top gifter" says "Kettle_Kat"
    And on stream, "Top gifter" says "2 subs"
    When Rookwood gifts 5 subs
    And OtherStreamer raids me with 42 viewers
    Then on stream, "Top of the stream" has:
      | row          | who           | amount     |
      | Top gifter   | Rookwood      | 5 subs     |
      | Biggest raid | OtherStreamer | 42 raiders |

  @core @overlays/donations-at-the-top
  Scenario: Donations at the top
    Given I am live
    And I have the widget "Top of the stream", with:
      | what  | is               |
      | Row 1 | Top donor        |
      | Row 2 | Biggest donation |
    And ModMina asked Ko-fi to keep them private
    When Kettle_Kat donates £5.00 on Ko-fi
    And Kettle_Kat donates £4.00 on Ko-fi
    And Rookwood donates US$50 on Ko-fi
    And Rookwood orders £50.00 from my shop
    Then on stream, "Top of the stream" has:
      | row              | who        | amount |
      | Top donor        | Kettle_Kat | £9.00  |
      | Biggest donation | Kettle_Kat | £5.00  |
    When SubSam donates £8.00 on Ko-fi
    Then on stream, "Top of the stream" has:
      | row              | who        | amount |
      | Top donor        | Kettle_Kat | £9.00  |
      | Biggest donation | SubSam     | £8.00  |
    When VipVera donates £9.50 on Ko-fi
    Then on stream, "Top of the stream" has:
      | row              | who     | amount |
      | Top donor        | VipVera | £9.50  |
      | Biggest donation | VipVera | £9.50  |
    When ModMina donates £20.00 on Ko-fi
    Then on stream, "Top of the stream" has:
      | row              | who     | amount |
      | Top donor        | VipVera | £9.50  |
      | Biggest donation | Someone | £20.00 |

  @screen @9g/start-again-and-undo
  Scenario: Start the tops again by hand, or change my mind
    Given I have the widget "Top of the stream", with:
      | what          | is         |
      | Before anyone | Nobody yet |
    And Kettle_Kat cheered 500 bits
    And I have the settings of the widget "Top of the stream" open
    When I press "Start again now"
    Then I am asked "Start the tops again now?"
    When I answer "Keep them"
    And I press "Look closer"
    Then the preview shows "Kettle_Kat"
    When I press "Close"
    And I press "Start again now"
    And I answer "Start again"
    Then I am told "Tops started again. Undo puts them back."
    And the page says "Last started today at"
    When I press "Look closer"
    Then the preview shows:
      | words                        |
      | Top cheerer, Nobody yet      |
      | Top gifter, Nobody yet       |
      | Biggest donation, Nobody yet |

  @core @overlays/tops-started-again-on-stream
  Scenario: Starting the tops again empties them for viewers, and Undo puts them back
    Given I am live
    And I have the widget "Top of the stream", with:
      | what          | is          |
      | Row 1         | Top cheerer |
      | Before anyone | Nobody yet  |
    And Kettle_Kat cheered 500 bits
    When I start the tops again
    Then on stream, "Top cheerer" says "Nobody yet"
    When 9 seconds pass
    And I undo "Tops started again. Undo puts them back."
    Then on stream, "Top of the stream" has:
      | row         | who        | amount   |
      | Top cheerer | Kettle_Kat | 500 bits |

  @core @9g/top-cheerer-variable
  Scenario: Say who is at the top in a text widget and in chat
    Given I am live
    And Kettle_Kat cheered 1200 bits
    And SubSam gifted 6 subs
    And Rookwood donated £5.00 on Ko-fi
    And I have the command "!top", with:
      | what          | is                                               |
      | Reply in chat | Top: {top_cheerer}, {top_gifter}, {top_donation} |
    And I have the widget "Text", with:
      | what | is                                               |
      | Text | Top: {top_cheerer}, {top_gifter}, {top_donation} |
    When Rookwood says "!top" in chat
    Then ShowSteward says "Top: Kettle_Kat (1,200 bits), SubSam (6 subs), Rookwood (£5.00)" in chat
    And on stream, "Text" says "Top: Kettle_Kat (1,200 bits), SubSam (6 subs), Rookwood (£5.00)"
