Feature: Setting up OBS for the first time

  @screen @obs/setup-says-where-obs-is @obs/setup-button-for-the-server
  Scenario Outline: Setup says what it found, and the button says what will happen
    Given <what is so>
    When I open "Connect OBS" in setup
    Then the page says "<words>"
    And I can press "<button>"

    Examples:
      | what is so                                  | words                                                 | button                             |
      | OBS isn't on this PC                        | OBS is not on this computer                           | Get OBS (free)                     |
      | OBS is closed                               | OBS is installed but not open                         | Open OBS for me                    |
      | OBS is open with 3 scenes                   | Running on this computer · 3 scenes                   | Connect                            |
      | OBS is open with its WebSocket server off   | OBS is open, but its remote control is switched off   | Close OBS and we will switch it on |
      | OBS is closed with its WebSocket server off | OBS is closed, and its remote control is switched off | Switch it on and open OBS          |

  @screen @obs/setup-obs-does-not-answer
  Scenario: OBS was open before its WebSocket server was switched on
    Given OBS opened before its WebSocket server was on
    When I open "Connect OBS" in setup
    Then the page says "Running on this computer"
    When 30 seconds pass
    Then the page says "OBS is open, but it does not answer"
    And I can press "Close OBS and open it again"

  @screen @obs/setup-version-notes
  Scenario: Setup says what it thinks of an older OBS
    Given OBS 31.1.2 is open
    When I open "Connect OBS" in setup
    Then the page says "Your OBS is too old"
    And the page has no "Continue"
    When OBS is updated to 32.0.0
    And I press "Check again"
    And 2 seconds pass
    And I press "Connect"
    Then the page says "You are on OBS 32"
    And I can press "Continue"

  @core @obs/setup-opens-obs @obs/switched-on-while-closed @obs/server-on-but-not-taken-up @obs/restart-obs
  Scenario Outline: One press, and OBS is there
    Given <what is so>
    When I press "<button>"
    Then OBS <closes or not>
    And OBS opens
    And OBS's WebSocket server is on
    And <what changed> in OBS's settings
    And OBS is connected

    Examples:
      | what is so                                    | button                      | closes or not        | what changed                          |
      | OBS is closed                                 | Open OBS for me             | isn't asked to close | nothing has changed                   |
      | OBS is closed with its WebSocket server off   | Switch it on and open OBS   | isn't asked to close | only the WebSocket server has changed |
      | OBS opened before its WebSocket server was on | Close OBS and open it again | closes               | nothing has changed                   |
      | OBS no longer loads ShowSteward's pages       | Restart OBS                 | closes               | nothing has changed                   |

  @screen @46/obs-found-and-connected @obs/setup-counts-its-steps @obs/scenes-ticked-for-me @obs/setup-obs-closes
  Scenario: Connecting OBS in setup, and choosing my scenes
    Given OBS has the scenes:
      | scene         |
      | Starting Soon |
      | Live Scene    |
      | BRB           |
    And the scene on air is "Live Scene"
    When I open "Connect OBS" in setup
    Then the page says "Step 2 of 7 · OBS"
    And I can't press "Continue"
    When I press "Connect"
    Then the page says:
      | words                                                          |
      | Connected to OBS 33.0.3                                        |
      | Scene collection "Main" · 3 scenes · current scene: Live Scene |
    When I press "Continue"
    Then "Add ShowSteward to your scenes" opens
    And these are ticked:
      | scene      |
      | Live Scene |
      | BRB        |
    And "Starting Soon" isn't ticked
    And nothing changes in OBS
    When I add the scene "Just Chatting" in OBS
    Then I can press "Add to 3 scenes"
    When OBS closes
    Then the page says "OBS is not connected"
    And I can press "Back to Connect OBS"

  @screen @obs/get-obs-opens-download @obs/switch-on-by-hand
  Scenario: I get OBS, and switch it on by hand
    Given OBS isn't on this PC
    And I am on "Connect OBS" in setup
    When I press "Get OBS (free)"
    Then "OBS's own download page" opens in my browser
    When I put OBS on this PC and open it
    Then the page says "OBS is open, but its remote control is switched off"
    When I press "I would rather do it myself"
    Then the page says "Tick Enable WebSocket server."

  @screen @obs/stopped-then-closed
  Scenario: Stop and leaving the page both stop it, and OBS closes after that
    Given OBS is open with its WebSocket server off
    And I am on "Connect OBS" in setup
    When I press "Close OBS and we will switch it on"
    And I press "Stop"
    Then ShowSteward is asked to "Stop waiting for OBS to close"
    When I press "Close OBS and we will switch it on"
    And I go to another page
    Then ShowSteward is asked to "Stop waiting for OBS to close"
    When I open "Connect OBS" in setup
    And OBS closes
    And 5 seconds pass
    Then the page says "You stopped this, but OBS had been asked to close by then, and now it has. Its settings are as they were."
    And I can press "Open OBS"

  @screen @46/steps-start-at-top
  Scenario: Every setup step has the same shape
    Given setup is open
    When I go through every step
    Then each starts at the top, with its heading in the same place
    And "Back" and the main button are right under the step
    And the button to pass over it always says "Skip this step"

  @screen @obs/setup-fits-small-window
  Scenario Outline: Setup fits a small window
    Given "Text size" is set to "<size>"
    When setup is 900 by 640
    And I open "<page>" in setup
    Then nothing is cut off
    And the foot of setup stays in sight

    Examples:
      | page                           | size |
      | Connect OBS                    | 125% |
      | Add ShowSteward to your scenes | 125% |
      | the last OBS page              | 125% |
      | Add ShowSteward to your scenes | 100% |
