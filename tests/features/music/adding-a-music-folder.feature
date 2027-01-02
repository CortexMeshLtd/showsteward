Feature: Adding a music folder

  Background:
    Given "Starter music" is off

  @core @35/add-a-folder
  Scenario: A "Do not stream" folder comes in by itself, and viewers never hear it
    Given I am live
    And I have no music of my own
    When I add the folder "Quiet", with:
      | what  | is            |
      | label | Do not stream |
      | songs | 3             |
    Then "Quiet" is labelled "Do not stream"
    And my library has 0 songs
    When the songs in "Quiet" have been read
    Then my songs are:
      | song   | label         |
      | Song 1 | Do not stream |
      | Song 2 | Do not stream |
      | Song 3 | Do not stream |
    And viewers hear nothing
    And every file in the folder "Quiet" is as it was

  @screen @music/two-folder-labels
  Scenario: Choosing a folder and its label
    Given I have no music of my own
    And I am on the Sources page
    When I press "Add a folder"
    Then I can choose these for "Label for this folder":
      | choice         |
      | Play on stream |
      | Do not stream  |
    And "Play on stream" is chosen
    When I choose "Do not stream"
    And I press "Browse…"
    And I close the window that opens without choosing
    Then "Do not stream" is chosen
    And "Folder" is empty
    When I type "E:\" in "Folder"
    And I press "Add folder"
    Then I am told "The folder was not added"
    And I am told "That is a whole drive. Choose the folder on it that your music is in, so ShowSteward doesn't search everything else."
    And "Folder" has the words "E:\"
    And "Do not stream" is chosen
    When I press the key "Escape"
    Then "Folders on this PC" says "No folders yet"

  @core @35a/refused-and-read-folders
  Scenario Outline: A folder ShowSteward won't take: <why not>
    Given I have the folder "D:\Music\Stream music", with:
      | what           | is   |
      | folders inside | Lofi |
    When I add the folder "<folder>"
    Then I am told "<reason>"
    And my folders are:
      | folder                |
      | D:\Music\Stream music |

    Examples:
      | why not                     | folder                     | reason                                                                                                               |
      | a whole drive               | D:\                        | That is a whole drive. Choose the folder on it that your music is in, so ShowSteward doesn't search everything else. |
      | the Windows folder          | C:\Windows                 | That folder belongs to Windows. Choose the folder your music is in.                                                  |
      | ShowSteward's own           | ShowSteward's own folder   | That folder is ShowSteward's own. Choose the folder your music is in.                                                |
      | I have it already           | D:\Music\Stream music      | ShowSteward already watches that folder.                                                                             |
      | it is inside one I have     | D:\Music\Stream music\Lofi | That folder is inside D:\Music\Stream music, which ShowSteward already watches, so its music is in your library.     |
      | one I have is inside it     | D:\Music                   | D:\Music\Stream music, which ShowSteward already watches, is inside that folder. Remove it first, then add this one. |
      | it is a song's file         | D:\Low Tide.mp3            | That is a file. Choose the folder it is in.                                                                          |
      | it isn't there              | D:\Gone                    | That folder can't be opened. Check that it is still there, then try again.                                           |
      | I am not allowed to open it | D:\Locked                  | ShowSteward isn't allowed to open that folder. Choose another, or change who may open it.                            |

  @core @35a/unplayable-files-listed
  Scenario: Which files play, and which don't yet
    Given the folder "Mixed bag" has these files:
      | file      | is    | length |
      | One.mp3   | MP3   | 3:10   |
      | Two.flac  | FLAC  | 2:45   |
      | Three.wav | WAV   | 0:30   |
      | Four.ogg  | Ogg   | 4:00   |
      | Five.opus | Opus  | 3:33   |
      | Six.m4a   | M4A   | 2:20   |
      | Seven.m4a | ALAC  | 3:00   |
      | Eight.wma | WMA   | 3:00   |
      | Nine.aiff | AIFF  | 3:00   |
      | Ten.mp3   | empty |        |
    When I add the folder "Mixed bag"
    And the songs in "Mixed bag" have been read
    Then my songs are:
      | song  | length |
      | Five  | 3:33   |
      | Four  | 4:00   |
      | One   | 3:10   |
      | Six   | 2:20   |
      | Three | 0:30   |
      | Two   | 2:45   |
    And these files in "Mixed bag" can't be played:
      | file      | beside it     |
      | Eight.wma | WMA           |
      | Nine.aiff | AIFF          |
      | Seven.m4a | ALAC          |
      | Ten.mp3   | Can't be read |

  @core @music/song-named-from-file
  Scenario: Songs with no details inside their files are named from the files
    Given the folder "Stream music" has these files:
      | file                              | details inside it |
      | A\Nora Vale - Low Tide.mp3        | none              |
      | B\03 Nora Vale - High Tide.mp3    | none              |
      | C\ES_Evening Tide - Nora Vale.mp3 | none              |
      | D\7 Rings.mp3                     | none              |
      | E\Cellar Door - Kato.mp3          | none              |
      | E\Lullabies - Kato.mp3            | none              |
    When I add the folder "Stream music"
    And the songs in "Stream music" have been read
    Then my songs are:
      | song         | artist    |
      | 7 Rings      |           |
      | Cellar Door  | Kato      |
      | Evening Tide | Nora Vale |
      | High Tide    | Nora Vale |
      | Low Tide     | Nora Vale |
      | Lullabies    | Kato      |

  @by-hand @music/my-real-music-folder @to-build
  Scenario: My own music folder
    Given my real music folder, with all the music I have
    When I add it
    Then I see the count go up until every song is there
    And my covers, titles and artists are right
