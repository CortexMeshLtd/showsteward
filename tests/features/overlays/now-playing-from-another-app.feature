Feature: The Now playing card for music in another app

  Background:
    Given "Now playing" is at the "bottom right" of the layout "Main"
    And "When to show it" is set to "Always"

  @screen @38/another-apps-song
  Scenario: Turning it on
    Given ShowSteward is running on "Windows, with its tray icon"
    When I open the Sources page
    And I turn on "Show what another app is playing"
    And I go to another page and come back
    Then "Show what another app is playing" is on
    And I can press "Add an app"

  @screen @38/windows-only-on-mac
  Scenario Outline: Computers that can't say what another app is playing
    Given ShowSteward is running on "<computer>"
    When I open the Sources page
    Then the page says "<words>"
    And I can't press "Show what another app is playing"

    Examples:
      | computer                       | words                                                                                                   |
      | Windows, without its tray icon | ShowSteward's tray icon reads this, and it isn't running. Quit ShowSteward and open it again.           |
      | Linux                          | This works on Windows only. On Linux, ShowSteward doesn't ask other apps what they are playing.         |

    @mac
    Examples:
      | computer                       | words                                                                                                   |
      | a Mac                          | This works on Windows only. macOS has no public way for ShowSteward to ask what another app is playing. |

  @core @38/followed-app-song @38/own-music-first
  Scenario: A song in an app I follow shows while my own music doesn't play
    Given I have these songs:
      | song        | artist          | label          |
      | Paper Boats | Northern Arcade | Play on stream |
      | Secret Song | Ava Low         | Do not stream  |
    And ShowSteward follows "Spotify"
    When "Spotify" plays "Tidewater" by "Northern Arcade"
    Then on stream, "Now playing" has:
      | what   | is              |
      | Title  | Tidewater       |
      | Artist | Northern Arcade |
      | Cover  | none            |
    When I play "Paper Boats"
    Then on stream, "Now playing" says "Paper Boats"
    When I pause the music
    Then on stream, "Now playing" says "Tidewater"
    When I play "Secret Song"
    Then on stream, "Now playing" isn't showing
    When I pause the music
    And "Spotify" stops
    Then on stream, "Now playing" isn't showing

  @core @38/unadded-app-hidden
  Scenario: An app I haven't added never shows
    Given "Show what another app is playing" is off
    When "Spotify" plays "Tidewater" by "Northern Arcade"
    And 1 minute passes
    Then on stream, "Now playing" isn't showing
    And ShowSteward hasn't asked Windows what is playing
    When I turn on "Show what another app is playing"
    And I add the app "Spotify"
    Then on stream, "Now playing" says "Tidewater"
    When "My browser" plays "My holiday" by "me"
    Then on stream, "Now playing" says "Tidewater"
    And nothing sent to my overlay has "My holiday"

  @by-hand @to-build @overlays/real-spotify-on-stream
  Scenario: Following a real Spotify, and not my browser
    Given Spotify is playing on my computer
    And my overlay is open in OBS
    When I press "Add an app"
    And I choose "Spotify"
    Then its song shows on the card in OBS while ShowSteward's own music is stopped
    When I play a video in a browser I haven't added
    Then nothing about it shows in OBS
