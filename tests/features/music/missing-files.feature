Feature: Finding music files that have gone

  Background:
    Given "Starter music" is off
    And I have these folders:
      | folder   |
      | D:\Music |

  @screen @35/missing-files
  Scenario: The library tells me songs have gone, until they are back
    Given I have these songs:
      | song      | folder  |
      | Amber     | Evening |
      | Low Sun   | Evening |
      | Tidewater | Evening |
    When I delete the folder "Evening"
    And 5 seconds pass
    And I open the Songs page
    Then the page says "3 tracks can't be found. They're skipped until their files are back."
    When I press "Find them"
    And I press "Look again"
    Then I am told "Looked again. 3 tracks are still missing."
    When I press "Remove from library"
    Then I am asked "Remove these tracks from your library?"
    When I answer "Keep them"
    Then these songs are missing:
      | song      |
      | Amber     |
      | Low Sun   |
      | Tidewater |
    When the folder "Evening" comes back
    And I press "Look again"
    Then I am told "Looked again. Every file was found."
    And the page says "Nothing is missing"

  @core @music/missing-by-folder
  Scenario: I show ShowSteward where a whole folder is now
    Given I have these songs:
      | song      | folder               | label          | also in                               |
      | Amber     | Lofi                 | Play on stream |                                       |
      | Low Sun   | Stream music\Evening | Do not stream  | Cosy building and Dawn                |
      | Tidewater | Stream music\Evening | Do not stream  | Cosy building, Dawn and my favourites |
    When I move the file "Tidewater.mp3" into the folder "D:\Elsewhere"
    And I delete the folder "Evening"
    And 5 seconds pass
    Then these songs are missing:
      | song      | folder  | is in       |
      | Low Sun   | Evening | 2 playlists |
      | Tidewater | Evening | 2 playlists |
    And the song "Tidewater" has:
      | what          | is                       |
      | can be played | no                       |
      | why           | Its file can't be found. |
    When I press "Find the folder" on "Evening"
    And I choose the folder "Lofi"
    Then I am told "None of these songs are in that folder."
    When I press "Find the folder" on "Evening"
    And I choose the folder "D:\Elsewhere"
    Then "Tidewater" can be played
    And "Tidewater" is a favourite
    And the playlist "Dawn" has:
      | song      |
      | Low Sun   |
      | Tidewater |
    And these songs are missing:
      | song    | folder  | is in       |
      | Low Sun | Evening | 2 playlists |
    When I put the file "Night Bus.mp3" in the folder "D:\Elsewhere"
    And 5 seconds pass
    Then my songs are:
      | song      | label          |
      | Amber     | Play on stream |
      | Low Sun   | Do not stream  |
      | Night Bus | Do not stream  |
      | Tidewater | Do not stream  |

  @core @35a/find-missing-files
  Scenario: I show ShowSteward where one song is now, or let it go
    Given I have these songs:
      | song      | folder  | also in                         |
      | Amber     | Autumn  | Cosy building and my favourites |
      | Low Sun   | Lofi    | Cosy building and my favourites |
      | Tidewater | Evening | Cosy building and my favourites |
      | Dawn Song | Evening | Cosy building and my favourites |
    When these files are saved again somewhere else, and the old ones deleted:
      | song      | saved as          | in the folder |
      | Tidewater | Tidewater new.mp3 | Evening       |
      | Low Sun   | Low Sun.mp3       | Chill         |
    And I delete the folder "Lofi"
    And I delete the file "Amber.mp3"
    And 5 seconds pass
    Then these songs are missing:
      | song      | folder  |
      | Amber     | Autumn  |
      | Low Sun   | Lofi    |
      | Tidewater | Evening |
    When I press "Find the file" on "Evening"
    And I choose the file "Tidewater new.mp3"
    And I press "Use that one" on "Lofi"
    Then these songs are missing:
      | song  | folder |
      | Amber | Autumn |
    And "Tidewater" is a favourite
    And "Low Sun" is a favourite
    When I press "Remove from library" on "Autumn"
    And I answer "Remove"
    Then no songs are missing
    And "Amber" isn't in my library
    And the playlist "Cosy building" has:
      | song      |
      | Low Sun   |
      | Tidewater |
      | Dawn Song |
    And no file on my computer is deleted

  @core @music/found-place-refused
  Scenario Outline: What I choose isn't the song: <what it is>
    Given I have these songs:
      | song          | artist    | file         | folder  |
      | Night Bus     | Kato      | Track 01.mp3 | Lofi    |
      | Quiet Harbour | Nora Vale | Track 01.mp3 | Evening |
    When I delete the file of "Quiet Harbour"
    And 5 seconds pass
    And I press "Find the file" on "Evening"
    And I choose the file "<name>"
    Then I am told "<reason>"
    And these songs are missing:
      | song          | folder  |
      | Quiet Harbour | Evening |
    And the song "Night Bus" is as I left it

    Examples:
      | what it is                                  | name                           | reason                                                                                                 |
      | another song's file with the same name      | Lofi\Track 01.mp3              | That file doesn't look like any of these. Choose the one with the same title.                          |
      | the right file, in a folder I haven't added | D:\Downloads\Quiet Harbour.mp3 | That file isn't in a folder ShowSteward watches. Move it into one of them, or add the folder it is in. |
      | a picture                                   | Evening\Cover.png              | That isn't a music file ShowSteward can play.                                                          |
