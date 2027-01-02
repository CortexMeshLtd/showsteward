Feature: My folders and their labels

  Background:
    Given "Starter music" is off

  @core @music/folder-label-reaches-songs
  Scenario: A label counts for every folder inside, until one has its own
    Given I have these songs:
      | song      | folder                 | label          |
      | Low Sun   | Stream music           | Play on stream |
      | Tidewater | Stream music\Lofi      | Play on stream |
      | Dawn      | Stream music\Lofi\Late | Play on stream |
      | Night Bus | Quiet                  | Do not stream  |
    When I label "Lofi" "Do not stream"
    Then my songs are:
      | song      | label          |
      | Dawn      | Do not stream  |
      | Low Sun   | Play on stream |
      | Night Bus | Do not stream  |
      | Tidewater | Do not stream  |
    When I label "Lofi" "The same as the folder it is in"
    Then "Tidewater" is labelled "Play on stream"
    When I move the file "Night Bus.mp3" into the folder "Stream music"
    And 5 seconds pass
    Then "Night Bus" is labelled "Play on stream"
    When I label "Stream music" "Do not stream"
    Then my songs are:
      | song      | label         |
      | Dawn      | Do not stream |
      | Low Sun   | Do not stream |
      | Night Bus | Do not stream |
      | Tidewater | Do not stream |
    When I remove the folder "Stream music" from ShowSteward
    Then my library has 0 songs
    And every file in the folder "Stream music" is as it was

  @core @35a/renamed-folder-keeps-label
  Scenario: A "Do not stream" folder keeps its label when I rename or move it
    Given I am live
    And I have these songs:
      | song      | folder             | label          | excluded |
      | Low Sun   | Stream music       | Play on stream | yes      |
      | Night Bus | Stream music\Quiet | Do not stream  |          |
      | Tidewater | Other music        | Play on stream | yes      |
    When I rename the folder "Quiet" to "Hushed"
    And I press "Play"
    Then viewers hear nothing
    When 5 seconds pass
    And I press "Play"
    Then "Night Bus" is labelled "Do not stream"
    And viewers hear nothing
    When I move the folder "Hushed" into the folder "Other music"
    And I press "Play"
    Then viewers hear nothing
    When 5 seconds pass
    And I press "Play"
    Then "Night Bus" is labelled "Do not stream"
    And viewers hear nothing

  @core @music/labels-outlive-damaged-settings
  Scenario: A damaged settings file never lets "Do not stream" music out
    Given I am live
    And I have these songs:
      | song      | folder | label          |
      | Night Bus | Quiet  | Play on stream |
    When 2 hours pass
    And I label "Quiet" "Do not stream"
    And the file "music-library.json" is damaged
    And ShowSteward restarts
    And I press "Play"
    Then "Night Bus" is labelled "Do not stream"
    And viewers can't hear "Night Bus"

  @core @music/new-folder-outlives-damaged-settings
  Scenario: A folder I have just added is still there when its settings file is damaged
    Given I have these songs:
      | song    | folder       |
      | Low Sun | Stream music |
    When 2 hours pass
    And I add the folder "Quiet", with:
      | what  | is |
      | songs | 3  |
    And 1 minute passes
    And the file "music-library.json" is damaged
    And ShowSteward restarts
    Then my library has 4 songs

  @screen @35/folder-tree-and-labels
  Scenario: Opening and closing a folder with the keyboard
    Given I have these folders:
      | folder       | folders inside |
      | Archive      |                |
      | Stream music | Lofi, Piano    |
      | Talks        |                |
    And I have these songs:
      | song    | file        | folder       |
      | Low Sun | Low Sun.mp3 | Stream music |
    And I am on the Folders page
    When I go to "Stream music" with the keyboard
    And I press the key "Right"
    Then "Lofi" is in the list
    And the keyboard is on "Stream music"
    When I press the key "Right"
    Then the keyboard is on "Lofi"
    When I press the key "Up"
    Then the keyboard is on "Stream music"
    When I press the key "Left"
    Then "Lofi" isn't in the list
    When I press the key "Enter"
    Then the list has:
      | File        | Title   |
      | Low Sun.mp3 | Low Sun |

  @screen @music/folder-opened-by-mouse
  Scenario: Moving through my folders, and what the page leaves to Sources
    Given I have these folders:
      | folder       | folders inside |
      | Archive      |                |
      | Stream music | Lofi, Piano    |
      | Talks        |                |
    And I am on the Folders page
    When I press the arrow in front of "Stream music"
    Then "Lofi" is in the list
    When I go to "Stream music" with the keyboard
    And I press the key "End"
    Then the keyboard is on "Talks"
    When I press the key "Home"
    Then the keyboard is on "Archive"
    When I press the key "Down"
    Then the keyboard is on "Stream music"
    And the page has none of these:
      | button                                         |
      | Add a folder                                   |
      | Remove Stream music                            |
      | Stream music: Play on stream. Change the label |
    When I press "Manage sources"
    Then the Sources page opens

  @screen @music/unplayable-files-shown
  Scenario: A folder on a portrait monitor, with files that can't be played
    Given these files in "Mixed bag" can't be played:
      | file      | beside it |
      | Four.aiff | AIFF      |
      | One.m4a   | ALAC      |
      | Three.wma | WMA       |
      | Two.wma   | WMA       |
    And I have these songs:
      | song    | folder    |
      | Low Sun | Mixed bag |
      | Amber   | Evening   |
    And the Studio is on a portrait monitor
    And I am on the Folders page
    When I open the folder "Mixed bag"
    Then "Watched folders" is above "Mixed bag"
    And both are as wide as the page
    And the page says "4 files here can't be played yet"
    When I press "Show them"
    Then the list has:
      | File      | Format |
      | Four.aiff | AIFF   |
      | One.m4a   | ALAC   |
      | Three.wma | WMA    |
      | Two.wma   | WMA    |
    When I choose "Play now" in the menu of "Low Sun"
    Then viewers can hear "Low Sun"
    When I press "Open in File Explorer"
    Then the folder "Mixed bag" opens on my computer
    When I open the Sources page
    And I choose "Show its music" in the menu of "Evening"
    Then the Folders page opens
    And "Amber" is in the list

  @screen @35/long-folder-paths
  Scenario Outline: A folder deep inside others, seen in <place>
    Given I have the folder "D:\Music\Everything I bought\2019 to 2024\Bandcamp and other shops\Evening", with:
      | what          | is      |
      | songs         | 2       |
      | missing songs | 1       |
      | album         | Evening |
    When I open <place>
    Then the folder "Evening" is shown by its own name, with the rest of its path dimmed and cut at the start
    When I point at "Evening"
    Then I see the whole of "D:\Music\Everything I bought\2019 to 2024\Bandcamp and other shops\Evening"

    Examples:
      | place                  |
      | the Folders page       |
      | the Sources page       |
      | the Missing files page |
      | the album "Evening"    |

  @screen @music/removing-folder-asks-first
  Scenario: My folders on the Sources page, from being read to being removed
    Given I have these folders:
      | folder       | songs | read | folders inside | from          |
      | Old music    | 12    | 12   |                | an old backup |
      | Stream music | 96    | 61   | Lofi, Podcasts | this computer |
    When I open the Folders page
    Then "Stream music" says "Scanning · 61 of 96 files"
    When I open the Sources page
    Then these say:
      | what         | says                                                                 |
      | Old music    | on another computer: it came with a backup, so it hasn't been opened |
      | Stream music | Reading · 61 of 96 tracks                                            |
    And I can press "Use this folder"
    When I press "Folders inside it" on "Stream music"
    Then these can each be labelled:
      | folder   | choices                                                        |
      | Lofi     | Play on stream, Do not stream, The same as the folder it is in |
      | Podcasts | Play on stream, Do not stream, The same as the folder it is in |
    When I press "Remove" on "Stream music"
    Then I am asked 'Remove "Stream music"?'
    And "Stream music" is in the list
    When I answer "Remove folder"
    Then "Stream music" isn't in the list
