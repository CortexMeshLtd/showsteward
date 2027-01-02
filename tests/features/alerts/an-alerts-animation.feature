Feature: What an alert plays in my theme

  @core @4/alerts-follow-theme @43/marquee-own-words @43/cosy-own-words
  Scenario Outline: Alerts look like the theme on stream, and each kind of payment has its own words
    Given the theme "<theme>" is on stream
    When I test the follow alert
    Then the follow alert looks as in "<theme>"
    When all the alerts have played
    And I test the donation alert
    Then the donation alert looks as in "<theme>"
    And the alert on stream says:
      | words                 |
      | DeeDeeBricks donated  |
      | £5.00                 |
      | "for the nether fund" |
    When all the alerts have played
    And I test the membership alert
    Then the alert on stream says:
      | words                        |
      | DeeDeeBricks became a member |
      | Gold                         |
      | "happy to help"              |
    When all the alerts have played
    And I test the shop order alert
    Then the alert on stream says:
      | words                        |
      | DeeDeeBricks bought 2 things |
      | £12.00                       |
      | from the Ko-fi shop          |
    When all the alerts have played
    And I test the commission alert
    Then the alert on stream says:
      | words                      |
      | DeeDeeBricks commissioned  |
      | £30.00                     |
      | "a pixel portrait, please" |

    Examples:
      | theme   |
      | Marquee |
      | Cosy    |
      | Clean   |
      | Neon    |

  @core @30/raid-plays-yours
  Scenario: My own animation for a raid is for the theme I picked it in
    Given the theme "Marquee" is on stream
    And I picked the animation "First pop" for the raid alert in "Marquee"
    When OtherStreamer raids me with 42 viewers
    Then the animation "First pop" plays
    When all the alerts have played
    And I put the theme "Neon" on stream
    And OtherStreamer raids me with 42 viewers
    Then the raid alert looks as in "Neon"

  @core @30/raid-back-to-marquee
  Scenario Outline: Going back to the theme's own
    Given the theme "Marquee" is on stream
    And I picked the animation "First pop" for the raid alert in "Marquee"
    When <I go back>
    And OtherStreamer raids me with 42 viewers
    Then the raid alert looks as in "Marquee"

    Examples:
      | I go back                          |
      | I press "Use Marquee's own"        |
      | I delete the animation "First pop" |

  @screen @30/new-one-already-listed
  Scenario: Picking my own animation for an alert, and going back
    Given I have the animation "First pop"
    And I have the theme "Marquee" open
    When I choose "Alerts"
    And I choose "Raid"
    And I press "Change animation…"
    And I choose "Base animations"
    And I choose "First pop"
    Then these say:
      | what | says      |
      | Raid | Your pick |
      | Raid | First pop |
    When I press "Use Marquee's own"
    Then "Raid" says "Marquee's own"
    And the page doesn't say "Your pick"
    When I make the animation "Third pop"
    And I press "Change animation…"
    And I choose "Base animations" for "Folder"
    Then "Third pop" is in the list

  @core @4/alerts-moved-at-update @alerts/real-older-copy-updated
  Scenario: My alerts play what they played before the update
    Given an older ShowSteward has the theme "Marquee" on stream, and these alerts:
      | alert                     | plays     | because                       |
      | Raid                      | First pop | I chose it for the alert      |
      | Follow                    | First pop | it is in an alert set of mine |
      | Cheer, 1,000 bits or more | First pop | I chose it for that size      |
    When I update ShowSteward
    Then the theme "Marquee" has:
      | what                      | is        |
      | Raid                      | First pop |
      | Follow                    | First pop |
      | Cheer, 1,000 bits or more | First pop |
    And there is the backup "Before alerts moved into themes"
    When OtherStreamer raids me with 42 viewers
    Then the animation "First pop" plays
    When Kettle_Kat follows me
    And Rookwood cheers 1000 bits
    And all the alerts have played
    Then the animation "First pop" plays 3 times

  @core @alerts/move-cut-off
  Scenario: My PC goes off in the middle of that update
    Given an older ShowSteward has the theme "Marquee" on stream, and these alerts:
      | alert                     | plays     | because                       |
      | Raid                      | First pop | I chose it for the alert      |
      | Follow                    | First pop | it is in an alert set of mine |
      | Cheer, 1,000 bits or more | First pop | I chose it for that size      |
    When I update ShowSteward
    And my PC goes off in the middle of it
    And I start ShowSteward
    And OtherStreamer raids me with 42 viewers
    Then the animation "First pop" plays
    When all the alerts have played
    And Kettle_Kat follows me
    Then the animation "First pop" plays 2 times
    When all the alerts have played
    And Rookwood cheers 1000 bits
    Then the animation "First pop" plays 3 times

  @core @alerts/no-backup-no-move
  Scenario: No room for that backup
    Given an older ShowSteward has the theme "Marquee" on stream, and these alerts:
      | alert | plays     | because                  |
      | Raid  | First pop | I chose it for the alert |
    And my disk is full
    When I update ShowSteward
    And OtherStreamer raids me with 42 viewers
    Then the animation "First pop" plays
    And there is no backup "Before alerts moved into themes"
    When my disk has room again
    And ShowSteward restarts
    Then there is the backup "Before alerts moved into themes"
