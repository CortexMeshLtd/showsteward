Feature: Diagnostics puts right what it can

  @screen @32b/diagnostics-counts
  Scenario Outline: A check never says Pass while there is something to fix
    Given <what is so>
    And I am not live
    When I open the Diagnostics page
    Then "<check>" says "<word>"
    And "<check>" has <a button> "Fix"

    Examples:
      | what is so                          | check            | word         | a button   |
      | the scene on air has no overlay     | Overlay in OBS   | Warning      | the button |
      | FFmpeg is missing                   | Media conversion | Warning      | no button  |
      | I disconnected OBS                  | OBS              | Switched off | no button  |
      | I was signed out of Twitch          | Twitch           | Warning      | the button |
      | OBS was open earlier, and is closed | OBS              | Closed       | no button  |
      | OBS has never been connected        | OBS              | Not set up   | no button  |

  @screen @shell/all-checks-run-again-words @shell/passed-checks-folded
  Scenario Outline: The checks that passed are one line, and running them again says how they went
    Given the checks say:
      | passed   | not set up   | warnings   | problems   |
      | <passed> | <not set up> | <warnings> | <problems> |
    When I open the Diagnostics page
    Then "<passed> checks passed" is folded
    When I press "Show them"
    Then the page has <passed> lines with "Pass"
    When I press "Hide them"
    Then "<passed> checks passed" is folded
    When I press "Run checks again"
    Then I am told "<words>"

    Examples:
      | passed | not set up | warnings | problems | words                                                     |
      | 9      | 2          | 2        | 0        | All checks run again. 9 passed, 2 not set up, 2 warnings. |
      | 13     | 0          | 0        | 0        | All checks run again. 13 passed, 0 warnings.              |
      | 11     | 0          | 1        | 1        | All checks run again. 11 passed, 1 warning, 1 problem.    |

  @screen @32b/fix-closed-obs @shell/fix-not-pressed-twice
  Scenario: I connect to an OBS that wasn't answering
    Given OBS doesn't answer
    When I open the Diagnostics page
    And 35 seconds pass
    Then "OBS" has the button "Fix"
    When OBS is there again, before ShowSteward tries it
    And I press "Fix" 2 times, quickly
    Then I am told "Connecting to OBS again" 1 time
    When 2 seconds pass
    And I press "Show them"
    Then "OBS" says "Pass"
    And "OBS" has no button "Fix"

  @core @shell/closed-obs-by-whether-i-am-live @shell/check-passes-when-obs-opens
  Scenario Outline: A closed OBS matters while I am live, and passes by itself once OBS opens
    Given OBS was open earlier, and is closed
    And <live>
    When the checks are run
    Then the check "OBS" is "<how bad>"
    And the check "OBS" says "OBS is not open. ShowSteward connects when it starts."
    When OBS opens
    Then the check "OBS" is "passed"

    Examples:
      | live                  | how bad   |
      | I am not live         | closed    |
      | I am live             | a warning |
      | I started a rehearsal | a warning |

  @core @shell/overlay-check-follows-the-scene
  Scenario: The overlay's check goes by the scene on air
    Given OBS has the scenes:
      | scene  | layout |
      | Gaming | Main   |
      | Guests |        |
    When I switch to the scene "Guests"
    Then the check "Overlay in OBS" is "a warning"
    And the check "Overlay in OBS" says "Guests"
    When I switch to the scene "Gaming"
    Then the check "Overlay in OBS" is "passed"

  @screen @32b/scene-without-overlay-fix
  Scenario: A scene without an overlay gets one from Diagnostics
    Given my overlay is open in OBS
    And the scene on air is "Guests"
    When I open the Diagnostics page
    Then "Overlay in OBS" says '"Guests" has no overlay'
    When I press "Fix" on "Overlay in OBS"
    And I press "Give it a layout"
    And I choose "Main"
    Then I am told "Guests now shows Main"
    And the source "ShowSteward Overlay: Main" is in the scene "Guests"
    And the check "Overlay in OBS" is "passed"
