Feature: Setup asks where my music is

  @screen @48/where-is-your-music
  Scenario: Ticking where my music is
    Given I have just installed ShowSteward
    When I open "Where is your music?" in setup
    Then nothing is ticked
    And the page doesn't say "can't be played"
    When I turn on "Folders on this computer"
    And I turn on "Plex"
    And I turn on "No music for now"
    Then only these are ticked:
      | choice           |
      | No music for now |
    When I go to "Plex" with the keyboard
    And I press the key "Space"
    Then only these are ticked:
      | choice |
      | Plex   |
    When I turn on "Music websites, such as Epidemic Sound"
    Then "Music websites, such as Epidemic Sound" says "Nothing to set up here. Open one at any time in Studio → Music → Web player."
    When setup is as small as it goes
    Then nothing is cut off
    And "Continue" is in view

  @screen @48/no-music-skips
  Scenario Outline: Continue opens only what I ticked, and Back shows it still ticked
    Given "Donations" is in my menu
    And I am on "Where is your music?" in setup
    When I turn on "<ticked>"
    And I press "Continue"
    Then the <next> page opens
    When I press "Back"
    Then "<ticked>" is on

    Examples:
      | ticked                   | next                      |
      | No music for now         | Donations                 |
      | Folders on this computer | Choose your music folders |
      | Plex                     | Connect Plex              |

  @screen @donations/music-step-back-still-ticked
  Scenario: With two ticked, my folders come first, and Back shows both still ticked
    Given I am on "Where is your music?" in setup
    When I turn on "Folders on this computer"
    And I turn on "Plex"
    And I press "Continue"
    Then the Choose your music folders page opens
    When I press "Back"
    Then only these are ticked:
      | choice                   |
      | Folders on this computer |
      | Plex                     |

  @core @48/another-apps-track @donations/unticking-keeps-music
  Scenario: Another app's track follows my tick, and unticking takes no music away
    Given I have the folder "My music"
    And Plex is connected
    And "Show what another app is playing" is off
    When I finish "Where is your music?" in setup with only these ticked:
      | choice                           |
      | Show what another app is playing |
    Then "Show what another app is playing" is on
    When I finish "Where is your music?" in setup with only these ticked:
      | choice           |
      | No music for now |
    Then "Show what another app is playing" is off
    And the folder "My music" is as I left it
    And Plex is connected

  @screen @donations/another-app-not-offered
  Scenario: Another app's track can't be ticked while the tray icon isn't running
    Given ShowSteward's tray icon isn't running
    When I open "Where is your music?" in setup
    Then I can't press "Show what another app is playing", as "ShowSteward's tray icon reads this, and it isn't running."

  @screen @48/add-music-folders
  Scenario: Adding my folders one after another
    Given I have these folders:
      | name               | has                                    |
      | Epidemic downloads | 3 songs from 2 albums and 2 artists    |
      | Old recordings     | an AIFF file and a WMA file            |
      | Empty              | nothing                                |
    And I am on "Choose your music folders" in setup
    When I press "Add a folder"
    And I choose the folder "Epidemic downloads"
    Then these say:
      | what                | says                |
      | Epidemic downloads  | 3 tracks · 2 albums |
      | Epidemic downloads  | Ready               |
      | Tracks found        | 3                   |
      | Artists             | 2                   |
      | Can't be played yet | 0                   |
    When I press "Add a folder"
    And I choose the folder "Old recordings"
    Then the page says "2 files can't be played yet"
    And the page says "They are in AIFF and WMA format. Convert them to FLAC or MP3 and they appear by themselves."
    When I press "Add a folder"
    And I choose the folder "Empty"
    Then "Empty" says "No music in this folder"
    When I press "Add a folder"
    And I choose no folder
    Then my folders are:
      | folder                      |
      | D:\Music\Epidemic downloads |
      | D:\Music\Old recordings     |
      | D:\Music\Empty              |

  @screen @donations/remove-folder-thinking-twice
  Scenario: Taking a folder out, and thinking twice
    Given I have the folder "Epidemic downloads"
    And I am on "Choose your music folders" in setup
    When I press "Remove Epidemic downloads"
    Then I am asked 'Remove "Epidemic downloads"?'
    When I answer "Cancel"
    Then "Epidemic downloads" says "Ready"

  @screen @48/folder-read-or-away
  Scenario: A big folder that is still being read, and one on an unplugged drive
    Given I have the folder "Old recordings"
    And the folder "Old recordings" can't be found
    And ShowSteward has read 148 of the 310 files in the folder "My music"
    When I open "Choose your music folders" in setup
    Then "My music" says "Reading 148 of 310 files…"
    And the page says "Tracks found so far"
    And "Old recordings" says "Can't be reached"
    And "Old recordings" says "The drive isn't plugged in."
    And I can press "Continue"

  @core @donations/remove-folder-keeps-files
  Scenario: Removing a folder deletes no music from my PC
    Given the song "Tidewater" is in my folder "My music"
    When I remove the folder "My music" from ShowSteward
    Then "Tidewater" isn't in my library
    And every file in the folder "My music" is as it was

  @by-hand @donations/real-music-in-setup @to-build
  Scenario: My own big folder, my own Plex and another app, in setup
    Given I added a real folder of thousands of songs on a USB drive in setup
    When I pull the drive out
    Then the folder says it can't be reached
    When I approve the code from setup on plex.tv, with my own Plex server on
    Then setup lists my server and its real music libraries
    When another app plays a song, and I tick "Show what another app is playing" in setup and press "Continue"
    Then it is on in Studio → Music → Settings → Sources
