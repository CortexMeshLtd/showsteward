Feature: Bringing playlists in and taking them out

  @core @35/import-and-export-playlist @music/export-opens-elsewhere
  Scenario: A playlist goes out to a file, and comes back the same
    Given I have these songs:
      | song       | artist    | length | from         |
      | Tidewater  | Nora Vale | 3:10   | Stream music |
      | Glasshouse | Nora Vale | 4:00   | Plex         |
      | Amber      | Kato      | 2:45   | Stream music |
      | Crème café | Zoë       | 3:33   | Stream music |
    And I have the playlist "Cosy building", with:
      | song       |
      | Tidewater  |
      | Glasshouse |
      | Amber      |
      | Crème café |
    When I save the playlist "Cosy building" as the file "Cosy building.m3u"
    Then the file "Cosy building.m3u" has:
      | song       | artist    | length | where                                |
      | Tidewater  | Nora Vale | 3:10   | D:\Music\Stream music\Tidewater.mp3  |
      | Amber      | Kato      | 2:45   | D:\Music\Stream music\Amber.mp3      |
      | Crème café | Zoë       | 3:33   | D:\Music\Stream music\Crème café.mp3 |
    And 1 song is left out
    When I delete the playlist "Cosy building"
    And I choose the file "Cosy building.m3u"
    Then the playlist "Cosy building" has:
      | song       |
      | Tidewater  |
      | Amber      |
      | Crème café |
    When I save the playlist "Cosy building" as the file "D:\Locked\Cosy building.m3u"
    Then I am told "The file could not be saved there. Try another folder."

  @core @music/import-from-another-computer
  Scenario: A playlist file from my old computer
    Given I have these songs:
      | song          | file                              |
      | Amber         | D:\Stream music\Amber.mp3         |
      | Night Bus     | D:\Stream music\Lofi\Track 01.mp3 |
      | Quiet Harbour | D:\Stream music\Dusk\Track 01.mp3 |
      | Tidewater     | D:\Stream music\Tidewater.mp3     |
    And I have the file "Rainy day.m3u", with:
      | line                          |
      | C:\Old computer\Tidewater.mp3 |
      | C:\Old computer\Track 01.mp3  |
      | C:\Old computer\Amber.mp3     |
      | C:\Old computer\Not mine.mp3  |
    When I choose the file "Rainy day.m3u"
    Then the playlist "Rainy day" has:
      | song      |
      | Tidewater |
      | Amber     |
    And 2 songs are left out

  @core @music/import-refused
  Scenario Outline: A playlist file that can't be used: <what it is>
    Given I have no playlists
    And I have the file "<file>", with:
      | what       | is           |
      | what it is | <what it is> |
    When I choose the file "<file>"
    Then I am told "<reason>"
    And I have no playlists

    Examples:
      | file         | what it is                             | reason                                                                                                  |
      | Four.m3u     | a playlist of 4 songs that aren't mine | None of the 4 files in that playlist are in your library. Add their folder first, then import it again. |
      | One.m3u      | a playlist of 1 song that isn't mine   | The file in that playlist isn't in your library. Add its folder first, then import it again.            |
      | Empty.m3u    | a playlist with nothing in it          | There are no tracks in that file.                                                                       |
      | Cover.png    | a picture                              | Choose an M3U or M3U8 playlist file.                                                                    |
      | Enormous.m3u | far too big for a playlist             | That file is too big to be a playlist.                                                                  |

  @screen @music/import-says-what-was-left-out
  Scenario Outline: What I am told when a playlist comes in without <lost> songs
    Given I have the file "Rainy day.m3u", with:
      | what               | is     |
      | songs I have       | 2      |
      | songs I don't have | <lost> |
    And I am on the Playlists page
    When I press "Import"
    And I choose the file "Rainy day.m3u"
    Then I am told "Imported Rainy day"
    And I am told "<words>"

    Examples:
      | lost | words                                                                  |
      | 0    | 2 tracks                                                               |
      | 1    | 2 tracks. 1 file in it is not in your library, so it was left out      |
      | 2    | 2 tracks. 2 files in it are not in your library, so they were left out |

  @screen @music/export-says-what-was-left-out
  Scenario Outline: What I am told when a playlist goes out without <plex> songs from Plex
    Given I have the playlist "Cosy building", with:
      | what                  | is     |
      | songs from my folders | 2      |
      | songs from Plex       | <plex> |
    And I have the playlist "Cosy building" open
    When I choose "Export as M3U" in the menu of "Cosy building"
    And I save it in the folder "Desktop" as "Cosy building.m3u"
    Then I am told "<words>"

    Examples:
      | plex | words                                                                        |
      | 0    | 2 tracks                                                                     |
      | 1    | 2 tracks. 1 track has no file on this computer now, so it was left out.      |
      | 2    | 2 tracks. 2 tracks have no file on this computer now, so they were left out. |
