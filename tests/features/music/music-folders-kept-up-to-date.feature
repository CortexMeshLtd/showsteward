Feature: My music folders stay up to date

  Background:
    Given "Starter music" is off

  @core @35a/new-song-and-renamed-folder
  Scenario: What I change in my folder shows by itself
    Given I have these songs:
      | song      | folder            |
      | New       | Stream music      |
      | Tidewater | Stream music\Lofi |
    And "Tidewater" is a favourite
    When I put the file "Low Sun.mp3" in the folder "Stream music"
    And 5 seconds pass
    Then my songs are:
      | song      |
      | Low Sun   |
      | New       |
      | Tidewater |
    When I rename the folder "Lofi" to "Chill"
    And 5 seconds pass
    Then the song "Tidewater" has:
      | what   | is                 |
      | folder | Stream music\Chill |
    And "Tidewater" is a favourite
    When half of the file "Big.flac" has been copied into the folder "Stream music"
    And 5 seconds pass
    Then there is no song "Big"
    When all of the file "Big.flac" has been copied into the folder "Stream music"
    And I change the title in the file of "New" to "New and better"
    And 5 seconds pass
    Then my songs are:
      | song           |
      | Big            |
      | Low Sun        |
      | New and better |
      | Tidewater      |
    And no songs are missing

  @core @35a/restart-keeps-everything
  Scenario: Everything is there again after a restart, and what I changed while ShowSteward was closed
    Given the folder "Stream music" has 100 songs
    And I label "Stream music\Quiet" "Do not stream"
    When ShowSteward restarts
    Then my library has 100 songs
    And "Stream music\Quiet" is labelled "Do not stream"
    And no song is read again
    When I close ShowSteward
    And I put the file "New.mp3" in the folder "Stream music"
    And I rename the file "Song 1.mp3" to "First.mp3"
    And I delete the file "Song 2.mp3"
    And I start ShowSteward
    And 5 seconds pass
    Then there is a song "New"
    And these songs are missing:
      | song   |
      | Song 2 |
    When I play "Song 1"
    Then viewers can hear "Song 1"

  @core @35a/usb-drive-pulled-out @35a/network-folder
  Scenario Outline: My music <goes>, and comes back
    Given I have these songs:
      | song      | folder   |
      | Tidewater | My music |
    And "Tidewater" is a favourite
    And I have the playlist "Cosy building", with:
      | song      |
      | Tidewater |
    When the folder "My music" <goes>
    And 45 seconds pass
    Then the song "Tidewater" has:
      | what          | is       |
      | can be played | no       |
      | why           | <reason> |
    When the folder "My music" comes back
    And <back within> pass
    Then "Tidewater" can be played
    And "Tidewater" is a favourite
    And the playlist "Cosy building" has:
      | song      |
      | Tidewater |

    Examples:
      | goes                    | reason                                                                          | back within |
      | is on a drive I unplug  | The drive isn't plugged in.                                                     | 15 seconds  |
      | is on a PC I switch off | The network folder can't be reached. The computer it is on may be switched off. | 45 seconds  |

  @core @music/network-folder-looked-at
  Scenario: A folder on another computer, and the new songs in it
    Given I put the file "Amber.mp3" in the folder "\\NAS\Music"
    When I add the folder "\\NAS\Music"
    And 5 seconds pass
    Then there is a song "Amber"
    When I put the file "Glasshouse.mp3" in the folder "\\NAS\Music"
    And I press "Scan now"
    And 5 seconds pass
    Then there is a song "Glasshouse"
    When I put the file "Low Sun.mp3" in the folder "\\NAS\Music"
    And 31 minutes pass
    Then there is a song "Low Sun"
    When I put the file "Tidewater.mp3" in the folder "\\NAS\Music"
    And ShowSteward restarts
    And 5 seconds pass
    Then there is a song "Tidewater"

  @core @35a/folder-from-a-backup
  Scenario: A backup from another computer has music folders in it
    Given the backup "Old PC" has the music folder "\\NAS\Albums", with 3 songs
    And the backup "Old PC" has the music folder "\\NAS\Music", with 2 songs
    When I restore the backup "Old PC"
    Then I am told "2 music folders are on another computer, so they wait for you. If they're yours, press Use this folder in Music, Settings, Sources."
    When 1 minute passes
    Then my library has 0 songs
    And ShowSteward hasn't opened either folder
    When I press "Use this folder" on "\\NAS\Music"
    And the songs in "\\NAS\Music" have been read
    Then my library has 2 songs
    When I add the folder "\\NAS\Albums"
    And the songs in "\\NAS\Albums" have been read
    Then my library has 5 songs
    And my folders are:
      | folder       |
      | \\NAS\Albums |
      | \\NAS\Music  |

  @by-hand @music/real-usb-drive @35a/safely-remove-drive @music/real-network-folder @to-build
  Scenario: Real drives and computers come and go
    Given my music is on a real USB drive and on another computer in the house
    When I choose "Safely remove" for that drive in Windows
    Then Windows says it is safe to remove
    When I pull the drive out and plug it in again
    Then its songs go grey, and are back within about 15 seconds
    When I switch the other computer off and on again
    Then its songs go grey with the reason, and come back

  @by-hand @35a/folders-on-a-mac @to-build
  Scenario: Music folders on a Mac
    Given ShowSteward on a Mac
    When I add a folder, add a song to it, rename a folder in it and pull out its drive
    Then it does all of that as it does on Windows
