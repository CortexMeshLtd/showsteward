Feature: ShowSteward switches on OBS's remote control for me

  Background:
    Given OBS is open with its WebSocket server off
    And I am not live

  @core @46/switch-on-websocket-server @78b/obs-helper @obs/new-password-is-strong
  Scenario: OBS closes, is changed and opens again as it was
    Given OBS has the profile "Games night" open
    And OBS has no password for its WebSocket server
    When I press "Close OBS and we will switch it on"
    And OBS closes
    Then OBS opens
    And OBS has the profile "Games night" open
    And OBS's WebSocket server is on
    And only the WebSocket server has changed in OBS's settings
    And OBS has a new password of 24 letters and numbers
    And ShowSteward never shows me OBS's password, nor writes it in its log
    And OBS is connected

  @core @obs/obs-slow-to-close @obs/stop-before-obs-closes @obs/helper-stopped
  Scenario: What I stopped stays stopped, even when OBS closes later
    When I press "Close OBS and we will switch it on"
    And 10 seconds pass
    Then I am told "OBS has not closed yet. Look at OBS: it may be asking you something. ShowSteward carries on by itself when OBS has closed."
    When I press "Stop"
    And OBS closes
    Then OBS's settings are as they were
    And I am told "You stopped this, but OBS had been asked to close by then, and now it has. Its settings are as they were."

  @core @obs/live-while-waiting
  Scenario: My stream starts while OBS is still closing
    When I press "Close OBS and we will switch it on"
    And 10 seconds pass
    And my stream starts
    Then I am told "You went live on Twitch, so ShowSteward stopped. OBS had been asked to close by then: if it asks you about that, keep it open. Its settings are as they were."
    And OBS stays open
    When OBS closes
    Then OBS's settings are as they were
    And I am told "You went live on Twitch, so ShowSteward stopped, but OBS had been asked to close by then, and now it has. Its settings are as they were."

  @core @obs/gives-up-waiting
  Scenario: ShowSteward stops waiting by itself, and says why
    When I press "Close OBS and we will switch it on"
    And 10 minutes pass
    Then I am told "OBS was not closed, so ShowSteward stopped waiting. Nothing was changed."
    And OBS stays open
    And OBS's settings are as they were

  @core @obs/wont-close-obs @obs/settings-damaged
  Scenario Outline: OBS is left open when closing it would do harm
    Given <what is so>
    When I press "Close OBS and we will switch it on"
    Then OBS stays open
    And OBS's settings are as they were
    And I am told "<words>"

    Examples:
      | what is so                             | words                                                                                                               |
      | my stream started                      | You are live on Twitch, so ShowSteward won't close OBS. Try again after your stream.                                |
      | two OBS are open                       | More than one OBS is open, so ShowSteward closed nothing. Close all but one and try again, or switch it on by hand. |
      | OBS's WebSocket settings can't be read | OBS's WebSocket settings file is damaged, so ShowSteward left it alone.                                             |

  @core @obs/i-close-obs-myself
  Scenario Outline: OBS can't be asked to close, so I close it
    Given OBS is <how it is>
    When I press "Close OBS and we will switch it on"
    Then I am told "<words>"
    When OBS closes
    Then OBS opens
    And OBS's WebSocket server is on
    And OBS is connected

    Examples:
      | how it is                             | words                                                                                                                                                                                         |
      | running as administrator              | OBS is running as administrator, so ShowSteward can't ask it to close. Close OBS yourself. ShowSteward carries on by itself when OBS has closed. It opens again without administrator rights. |
      | in the notification area by the clock | OBS is in the notification area by the clock, where ShowSteward can't reach it. Right-click its icon there and choose Exit. ShowSteward carries on by itself when OBS has closed.             |
      | open with its Settings window         | OBS has another of its windows open, so it can't close. Close that window, then close OBS. ShowSteward carries on by itself when OBS has closed.                                              |

  @core @obs/only-projector-closed
  Scenario: Only a projector closes
    Given OBS has a projector open on top
    When I press "Close OBS and we will switch it on"
    And only the projector closes
    And 1 minute passes
    Then OBS was asked to close 4 times
    And OBS's settings are as they were
    When OBS closes
    Then OBS's WebSocket server is on
    And OBS opens

  @core @obs/settings-put-back-on-failure
  Scenario: The change goes wrong
    Given OBS's settings can't be saved
    When I press "Close OBS and we will switch it on"
    And OBS closes
    Then OBS opens
    And OBS's settings are as they were
    And I am told "ShowSteward could not change OBS's settings file, so it is as it was."

  @core @obs/obs-not-back-after-switch
  Scenario Outline: OBS doesn't come back as it should
    Given <what will happen>
    When I press "Close OBS and we will switch it on"
    And OBS closes
    And 90 seconds pass
    Then I am told "OBS's remote control was switched on, but ShowSteward could not connect to OBS. Check that OBS has opened and isn't asking you something."
    When OBS opens and answers
    Then OBS is connected
    And I am told nothing

    Examples:
      | what will happen                                |
      | OBS will be started, but never open             |
      | OBS will open again, but not answer ShowSteward |

  @by-hand @to-build @46/real-obs-on-windows @46/real-obs-projector-open @78b/helper-real-obs
  Scenario Outline: The real OBS on Windows
    Given my own OBS is <how it is>, with its WebSocket server off
    When I let ShowSteward switch it on, from <where>
    Then <what happens>

    Examples:
      | how it is                     | where          | what happens                                                                    |
      | open as usual                 | setup          | it closes, opens again with the same profile and scene collection, and connects |
      | open as usual                 | the OBS helper | it closes, opens again with the same profile and scene collection, and connects |
      | open with a projector on top  | setup          | OBS itself closes and opens again, not only the projector                       |
      | in the notification area      | setup          | I am told to right-click its icon there and choose Exit                         |
      | open with its Settings window | setup          | I am told that OBS has another of its windows open                              |
      | running as administrator      | setup          | I am told to close OBS myself                                                   |

  @by-hand @to-build @obs/real-obs-stopped-half-way
  Scenario: Stopping while the real OBS asks its own question
    Given setup asked my own OBS to close, OBS asks me something, and I pressed "Stop"
    When I let OBS close
    Then the page says it closed, with "Open OBS"

  @by-hand @to-build @46/switch-on-a-mac
  Scenario: The real OBS on a Mac
    Given my own OBS is open on a Mac
    When setup switches its remote control on
    Then macOS asks once whether ShowSteward may control OBS
    And after I allow it OBS closes, opens again and connects
