Feature: Music on the dashboard

  @screen @40/no-music-added @36/nothing-added-yet @music/no-other-app-playing
  Scenario: Before I have any music
    Given I have no music of my own
    And "Starter music" is off
    And "Show what another app is playing" is on
    And "ShowSteward Music" isn't in OBS
    When I open the dashboard
    Then the Music panel says:
      | words                            |
      | No music yet                     |
      | Choose a folder or connect Plex. |
    And the dashboard doesn't say '"ShowSteward Music" is missing from OBS'
    When I press "Add music"
    Then the Sources page opens
    And these say:
      | what                        | says                                                    |
      | Folders on this PC          | Add a folder of music from this computer.               |
      | Plex                        | Play the music on your Plex server through ShowSteward. |
      | What another app is playing | No apps to follow yet. Add one to show what it plays.   |
    And I can press:
      | button       |
      | Add a folder |
      | Connect Plex |
      | Add an app   |
    When I press "Add an app"
    Then the page says "No other app is playing anything. Start a track in the app, then look again."

  @screen @40/track-and-controls @40/drag-position
  Scenario: The track in the Music panel
    Given I have these songs:
      | song        | artist          | length |
      | First Light | Northern Arcade | 3:00   |
    And my settings are:
      | setting | is  |
      | Stream  | 45  |
      | Listen  | 70  |
      | Shuffle | off |
      | Repeat  | off |
    And "First Light" is at 1:15
    And the dashboard is open
    When "First Light" gets to 1:20
    Then the Music panel says:
      | words           |
      | First Light     |
      | Northern Arcade |
      | 1:20            |
      | 3:00            |
      | 45              |
      | 70              |
    When I press "Shuffle"
    And I press "Repeat"
    Then "Shuffle" is on
    And I can press "Repeat all"
    When I hold the position at 2:00
    Then "First Light" plays on from where it was
    When I let go of the position
    Then "First Light" is at 2:00
    When I press "Pause"
    Then the music is paused

  @screen @music/panel-buttons @music/track-ends-while-held @music/panel-says-lowered
  Scenario: Moving from track to track in the Music panel
    Given I have these songs:
      | song        | length |
      | Second Wind | 0:40   |
    And "First Light" is at 1:20
    And up next are:
      | song        |
      | Second Wind |
      | Amber       |
    And the dashboard is open
    When I press "Previous"
    Then "First Light" is at 0:00
    When I press "Next"
    Then "Second Wind" is playing
    When I hold the position at 0:20
    And "Second Wind" ends
    And I let go of the position
    Then "Amber" is at 0:00
    When an alert lowers the music
    Then the Music panel says "Ducking"
    When the alert ends
    Then the Music panel doesn't say "Ducking"

  @screen @40/queue-changes @music/panel-queue-tidied
  Scenario: Tidying the queue in the Music panel
    Given "Tidewater" is playing
    And up next are:
      | song       |
      | Amber      |
      | Low Sun    |
      | Glasshouse |
    And I have "Queue" open in the Music panel
    When I move "Glasshouse" above "Low Sun"
    Then up next are:
      | song       |
      | Amber      |
      | Glasshouse |
      | Low Sun    |
    When I press the key "Alt + Up" on "Glasshouse"
    Then up next are:
      | song       |
      | Glasshouse |
      | Amber      |
      | Low Sun    |
    When I press "Remove Amber"
    Then I am told "Removed from the queue"
    And up next are:
      | song       |
      | Glasshouse |
      | Low Sun    |
    When I save the queue as the playlist "Evening"
    Then I am told "Saved as Evening"
    When I press "Clear"
    And I answer "Clear queue"
    Then I am told "Queue cleared"
    And "Tidewater" is playing

  @screen @40/do-not-stream-while-live @music/panel-queue-says-skipped @music/panel-says-send-is-off
  Scenario: The Music panel says when only I hear the music
    Given I am live
    And I have these songs:
      | song        | label          |
      | Quiet Hours | Do not stream  |
      | Night Drive | Do not stream  |
      | Open Road   | Play on stream |
    And "Quiet Hours" is playing
    And up next are:
      | song        |
      | Night Drive |
    When I open the dashboard
    Then the Music panel says:
      | words                                             |
      | Only you hear this: it's labelled "Do not stream" |
    When I press "Queue"
    Then "Night Drive" says "will be skipped because you're live"
    When I play "Open Road"
    And I open the Audio routing page
    And I turn off "Send music to stream"
    And I open the dashboard
    And I press "Player"
    Then the Music panel says:
      | words                                             |
      | Only you hear this: "Send music to stream" is off |

  @screen @40/why-button-cannot-work
  Scenario: A button that can't do anything says why
    Given "Moss Radio" is playing in the web player
    And ShowSteward's tray icon isn't running
    And the dashboard is open
    When I press "Next"
    Then I am told "The track was not skipped"
    And I am told "ShowSteward can't reach Moss Radio's own buttons while the tray icon isn't running. Skip the track on its page."

  @screen @40/portrait-and-narrow-panel @40/small-form-menus @music/small-panel-save-queue @music/small-panel-more-menu
  Scenario: A narrow Music panel still has everything
    Given "First Light" is playing
    And up next are:
      | song        |
      | Second Wind |
      | Amber       |
      | Low Sun     |
      | Glasshouse  |
    And "Shuffle" is on
    And the dashboard is open
    When I make the Music panel 300 pixels wide
    Then the Music panel has:
      | what           | where        |
      | the track      | in the panel |
      | its position   | in the panel |
      | Pause and Next | in the panel |
      | both volumes   | in the panel |
    And nothing is cut off
    When I open the menu of "Music"
    Then the menu has:
      | choice  | ticked |
      | Shuffle | yes    |
      | Repeat  | no     |
      | Library | no     |
    When I press "Queue, 4 up next"
    Then the list "Up next" has:
      | song        |
      | Second Wind |
      | Amber       |
      | Low Sun     |
      | Glasshouse  |
    And I can press:
      | button             |
      | Remove Second Wind |
      | Save as playlist   |
      | Clear              |
    When I save the queue as the playlist "Evening"
    Then I am told "Saved as Evening"
    And I can press "Clear"
    When I press the key "Escape"
    Then "Up next" closes

  @screen @music/panel-on-portrait-screen @40/compact-music-line
  Scenario: Music on a portrait screen and on the compact strip
    Given "First Light" is playing
    When the dashboard is on a portrait monitor
    Then the Music panel has:
      | what             | where         |
      | the whole player | in the panel  |
      | Player           | in its header |
      | Queue            | in its header |
    When I open the compact strip
    Then the compact strip has:
      | what        | where                                  |
      | First Light | at the right end of the counters' line |
      | Pause       | at the right end of the counters' line |
      | Next        | at the right end of the counters' line |
    When I make the compact strip taller
    Then the compact strip has:
      | what        | where               |
      | First Light | in the music's line |
      | Pause       | in the music's line |
      | Next        | in the music's line |
      | Stream      | in the music's line |
