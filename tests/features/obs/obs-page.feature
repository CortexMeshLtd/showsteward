Feature: The OBS page in the Studio

  @screen @78b/connected-banner @obs/reconnected-said @obs/page-follows-collection @obs/left-out-scene-named
  Scenario: What the page is connected to
    Given it is "19:05"
    And OBS is connected
    And I answered "Not in this scene" for "Raid"
    When I open the OBS page
    Then the page says:
      | words                                                        |
      | On this PC · scene collection "Main" · connected since 19:05 |
      | Left out of Raid                                             |
    And the page says that ShowSteward reconnects by itself
    When I switch to the scene collection "Charity night"
    Then the page says 'On this PC · scene collection "Charity night" · connected since 19:05'
    When it is "20:30"
    And I press "Reconnect"
    Then I am told "Reconnected to OBS 33.0.3"
    When 2 seconds pass
    Then the page says 'On this PC · scene collection "Charity night" · connected since 20:30'

  @screen @78/music-card-and-address @obs/music-address-copied @obs/check-both-sources
  Scenario: The ShowSteward Music card
    Given OBS has the scenes:
      | scene      | sources           |
      | Live Scene | ShowSteward Music |
      | BRB        | ShowSteward Music |
    When I open the OBS page
    Then "ShowSteward Music" says "In every scene"
    And "ShowSteward Music" says "Live Scene"
    And "ShowSteward Music" says "BRB"
    And "ShowSteward Music" says the music page's address
    When I press "Copy" on "ShowSteward Music"
    Then I have copied the music page's address
    And I am told "The music page's address copied"
    When I press "Check again"
    Then I am told how "ShowSteward Overlay: Main" and "ShowSteward Music" are

  @screen @obs/helper-asks-first @obs/helper-shows-its-steps @obs/helper-finished
  Scenario: The OBS helper says what it will do, and how far it is
    Given OBS is open with its WebSocket server off
    And I am on the OBS page
    When I press "Run the OBS helper"
    Then I am asked "Close OBS and switch its remote control on?"
    And the page says "OBS closes, ShowSteward switches on the WebSocket server in OBS's own settings, with a password only this computer knows, and OBS opens again."
    When I answer "Not now"
    Then ShowSteward isn't asked to do anything
    When I press "Run the OBS helper"
    And I answer "Close OBS and we will switch it on"
    Then the page says:
      | words                                    |
      | OBS closes                               |
      | Its remote control is switched on        |
      | OBS opens again and ShowSteward connects |
    And I can press "Stop"
    When OBS closes
    And 10 seconds pass
    Then the page says "Connected to OBS 33.0.3"

  @screen @obs/helper-left-half-way
  Scenario: Leaving the page stops the OBS helper
    Given OBS is open with its WebSocket server off
    And I am on the OBS page
    When I press "Run the OBS helper"
    And I answer "Close OBS and we will switch it on"
    And I go to another page
    Then ShowSteward is asked to "Stop waiting for OBS to close"

  @screen @obs/restart-obs-asks-first
  Scenario: I would rather not restart OBS now
    Given OBS no longer loads ShowSteward's pages
    When I open the Diagnostics page
    And I press "Restart OBS"
    Then I am asked "Restart OBS?"
    When I answer "Not now"
    Then "Restart OBS?" closes
    And ShowSteward isn't asked to do anything

  @core @obs/restart-obs-refused
  Scenario Outline: OBS is not restarted in the middle of something
    Given OBS is connected
    And <what is so>
    When I press "Restart OBS"
    Then OBS stays open
    And I am told "<words>"

    Examples:
      | what is so       | words                                                                                          |
      | I am live        | You are live on Twitch, so ShowSteward won't close OBS. Try again after your stream.           |
      | OBS is recording | OBS is streaming or recording, so ShowSteward won't close it. Try again when that has stopped. |

  @by-hand @to-build @obs/test-alert-in-real-obs
  Scenario: A test alert in the real OBS
    Given my own OBS is open, and setup has put ShowSteward into my scenes
    When I press "Send a test alert"
    Then I see the follow alert in OBS's preview

  @screen @obs/music-kept-in-obs @obs/music-removed-by-me-said
  Scenario: I decide to keep the music in OBS, then take it out after all
    Given OBS has the scenes:
      | scene | sources           |
      | BRB   | ShowSteward Music |
    And I am on the OBS page
    When I press "Remove from OBS" on "ShowSteward Music"
    Then I am asked "Remove this source from OBS?"
    When I answer "Keep it"
    Then "Remove this source from OBS?" closes
    And ShowSteward isn't asked to do anything
    When I press "Remove from OBS" on "ShowSteward Music"
    And I answer "Remove"
    Then I am told "Source removed from OBS"
    And "ShowSteward Music" says "Removed by you"
    And I can press "Put it back in OBS"
