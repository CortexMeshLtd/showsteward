Feature: ShowSteward finds OBS

  @core @2a/obs-opens-by-itself @obs/reconnects-by-itself @obs/password-found-for-me
  Scenario: ShowSteward connects by itself, and finds OBS's password
    Given the scene on air is "Gameplay"
    And OBS is closed
    And OBS's own settings have the password "kettle123"
    When OBS opens
    Then OBS is connected
    And the scene on air is "Gameplay"
    And I am not asked anything
    And "kettle123" is in none of ShowSteward's files
    And ShowSteward never shows me "kettle123"
    When OBS closes
    And OBS opens
    And 15 seconds pass
    Then OBS is connected
    When OBS's password changes to "teapot456"
    Then OBS isn't connected
    When OBS's own settings have the password "teapot456"
    Then OBS is connected

  @core @obs/password-typed-once
  Scenario: A password it can't find is asked for once
    Given OBS is closed
    And OBS's password "kettle123" isn't in its own settings
    When OBS opens
    Then I am told "OBS asks for a password, and ShowSteward could not find it in OBS's settings."
    When I type the OBS password "wrong"
    Then I am told "OBS did not accept the password typed into ShowSteward."
    When I type the OBS password "kettle123"
    Then OBS is connected
    When ShowSteward restarts
    Then OBS is connected

  @core @obs/says-why-not-connected
  Scenario Outline: It says what stops it connecting
    Given <what is so>
    When ShowSteward tries to connect
    Then OBS isn't connected
    And I am told "<words>"

    Examples:
      | what is so                                | words                                                                                       |
      | OBS is closed                             | OBS is not open.                                                                            |
      | OBS is open with its WebSocket server off | OBS's remote control (its WebSocket server) is switched off, so ShowSteward cannot connect. |
      | another program has taken OBS's port 4455 | Another program on this computer is using port 4455, so ShowSteward cannot reach OBS there. |
      | OBS 31.1.2 is open                        | Your OBS is too old.                                                                        |

  @core @46/obs-version-notes @obs/updated-then-check-again
  Scenario Outline: An old OBS, before and after I update it
    Given OBS <version> is open
    When ShowSteward tries to connect
    Then OBS <is or isn't> connected
    And Diagnostics says "<words>"
    When OBS is updated to 33.0.3
    And I press "Check again"
    Then OBS is connected
    And Diagnostics says nothing about my version of OBS

    Examples:
      | version | is or isn't | words                                                                                                                                             |
      | 31.1.2  | isn't       | You have OBS 31.1.2. ShowSteward needs OBS 32 or later, and works best with OBS 33 or later. Updating is free and keeps your scenes and settings. |
      | 32.0.0  | is          | You are on OBS 32. Some things may not work. Updating OBS is recommended.                                                                         |

  @core @obs/removed-in-obs @obs/left-alone-until-switched-on @obs/reconnect-button
  Scenario: ShowSteward leaves OBS alone when I say so
    Given OBS has been connected since "19:05"
    When it is "20:30"
    And I press "Reconnect"
    Then OBS has been connected since "20:30"
    When I remove ShowSteward from OBS's list of connected programs
    And 1 minute passes
    Then OBS isn't connected
    When I press "Try now"
    Then OBS is connected
    When I turn off "Connect when ShowSteward starts"
    And ShowSteward restarts
    Then OBS isn't connected
    When I turn on "Connect when ShowSteward starts"
    Then OBS is connected
