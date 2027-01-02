Feature: Which other messages I get, and where

  @screen @32b/notifications-per-event
  Scenario: Each kind of message starts where it is most use, and what I choose is kept
    Given I have just installed ShowSteward
    When I open the Warnings page
    Then "Raids, donations, updates and more" says "5 shown in the app, 1 by Windows, 2 with a sound"
    And "Quiet while live" is on
    When I open "Raids, donations, updates and more"
    Then the list has:
      | message                       | In the app | Windows | Sound |
      | Connection lost or back       | on         | on      | off   |
      | Raids coming in               | on         | off     | on    |
      | Donations                     | on         | off     | off   |
      | Follows and subs              | off        | off     | off   |
      | Alerts held for your approval | on         | off     | on    |
      | Update ready                  | on         | off     | off   |
    When I turn on "Windows" on "Raids coming in"
    And I go to another page and come back
    And I open "Raids, donations, updates and more"
    Then the list has:
      | message                       | In the app | Windows | Sound |
      | Connection lost or back       | on         | on      | off   |
      | Raids coming in               | on         | on      | on    |
      | Donations                     | on         | off     | off   |
      | Follows and subs              | off        | off     | off   |
      | Alerts held for your approval | on         | off     | on    |
      | Update ready                  | on         | off     | off   |

  @core @shell/what-each-message-says
  Scenario Outline: Each message says what happened
    Given every kind of message is on
    And I am not live
    When <what happens>
    Then I am told "<words>"

    Examples:
      | what happens                                      | words                                      |
      | Rookwood raids me with 34 viewers                 | Rookwood is raiding with 34 viewers        |
      | Rookwood raids me with 1 viewer                   | Rookwood is raiding with 1 viewer          |
      | Rookwood donates £5.00 on Ko-fi                   | Rookwood donated £5.00 on Ko-fi            |
      | somebody commissions me for £30.00 on Ko-fi       | Someone commissioned you on Ko-fi · £30.00 |
      | Kettle_Kat's follow alert is held for my approval | An alert is waiting for your approval      |
      | 2 alerts are held for my approval at once         | 2 alerts are waiting for your approval     |

  @core @shell/raid-message-says-its-alert
  Scenario Outline: A raid's message says what its alert is doing
    Given the raid alert is on
    And <what is so>
    When OtherStreamer raids me with 42 viewers
    Then I am told "<words>"

    Examples:
      | what is so                                 | words                                        |
      | no alert is playing                        | The raid alert is playing now.               |
      | Kettle_Kat's follow alert is playing       | The raid alert plays next.                   |
      | alerts are paused                          | The raid alert plays once you resume alerts. |
      | the raid alert waits for my approval first | The raid alert is waiting for your approval. |

  @core @shell/quiet-while-live
  Scenario: While I am live only what matters comes through
    Given I am live
    And OBS is connected
    And "Quiet while live" is on
    When OtherStreamer raids me with 42 viewers
    And OBS closes
    And 15 seconds pass
    Then I am told "Lost the connection to OBS"
    And I am not told "OtherStreamer is raiding with 42 viewers"
    When OBS opens
    And 1 minute passes
    And I turn off "Quiet while live"
    And OtherStreamer raids me with 42 viewers
    And OBS closes
    And 15 seconds pass
    Then I am told "OtherStreamer is raiding with 42 viewers"
    And I am told "Lost the connection to OBS"

  @core @shell/tests-are-not-told
  Scenario: Tests and old donations send no message
    Given every kind of message is on
    And ShowSteward was closed when Rookwood donated £5.00 on Ko-fi
    When I send a test raid
    And I send a test of £3.00 from Ko-fi
    And Rookwood's donation arrives
    And Kettle_Kat donates £2.00 on Ko-fi
    Then I am told only "Kettle_Kat donated £2.00 on Ko-fi"

  @screen @shell/held-alert-not-said-twice
  Scenario: An alert I can already see waiting has no second message
    Given the dashboard is open
    When Kettle_Kat's follow alert is held for my approval
    Then I hear the sound of "Alerts held for your approval"
    And I am told nothing
    When I take the Activity panel off my dashboard
    And SubSam's sub alert is held for my approval
    Then I hear the sound of "Alerts held for your approval"
    And I am told "An alert is waiting for your approval"

  @screen @shell/update-told-once
  Scenario: An update that is ready is told once
    Given "Update ready" is on
    And the dashboard is open
    When the update "2.0.4" is "ready"
    Then I am told "Update ready: 2.0.4" 1 time
    When Twitch says I am live
    And my stream ends
    Then I am told "Update ready: 2.0.4" 1 time
